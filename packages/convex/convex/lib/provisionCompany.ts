import {
  DEFAULT_ACCENT_COLOR,
  DEFAULT_PRIMARY_COLOR,
  isOrganizationTenantId,
} from "@itam/shared";
import type { Id } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";
import { writeAudit } from "./audit";
import { cleanCompanyLimit } from "./companyLimits";
import { companyByDirectory, companyBySlug, requireColor, requireSlug } from "./company";
import { normalizeEntraWrite } from "./entraSettings";
import { itamError } from "./errors";
import { hashPassword } from "./password";
import { seedSystemRoles } from "./seed";
import { publicCompanyUrl } from "./tenets";

export type ProvisionArgs = {
  name: string;
  slug: string;
  entraDirectoryId?: string;
  clientId?: string;
  clientSecret?: string;
  /** Paid Entra SSO add-on. Defaults to true when Entra details are supplied (legacy callers). */
  ssoAddonEnabled?: boolean;
  /** Initial owner password for non-SSO companies. Required there: it creates the bootstrap owner. */
  ownerPassword?: string;
  primaryColor?: string;
  accentColor?: string;
  primaryContactName?: string;
  primaryContactEmail?: string;
  plan?: "standard" | "internal";
  userLimit?: number | null;
  assetLimit?: number | null;
};

export async function provisionCompany(
  ctx: MutationCtx,
  args: ProvisionArgs,
  options: { apexDomain: string; actorOperatorId?: Id<"platformOperators"> },
) {
  const name = args.name.trim();
  if (name.length < 2 || name.length > 80) {
    throw itamError("BAD_REQUEST", "Company name must be 2–80 characters.");
  }
  const slug = requireSlug(args.slug);
  if (await companyBySlug(ctx, slug)) {
    throw itamError("BAD_REQUEST", "That company slug is already in use.");
  }
  const contact = contactFields(args.primaryContactName, args.primaryContactEmail);
  const ssoEnabled = args.ssoAddonEnabled ?? Boolean(args.entraDirectoryId?.trim());
  const now = Date.now();
  const userLimit = cleanCompanyLimit(args.userLimit);
  const assetLimit = cleanCompanyLimit(args.assetLimit);

  let entra: ReturnType<typeof normalizeEntraWrite> | null = null;
  if (ssoEnabled) {
    const directoryId = args.entraDirectoryId?.trim() ?? "";
    if (!isOrganizationTenantId(directoryId)) {
      throw itamError(
        "BAD_REQUEST",
        "Entra tenant id must be the organization directory GUID. common, organizations, and consumers are not allowed.",
      );
    }
    if (await companyByDirectory(ctx, directoryId)) {
      throw itamError("BAD_REQUEST", "That Entra directory is already used by another company.");
    }
    entra = normalizeEntraWrite(
      { tenantId: directoryId, clientId: args.clientId ?? "", clientSecret: args.clientSecret ?? "" },
      null,
      now,
    );
  } else {
    // A non-SSO company has no directory sync to create its first admin, so
    // provisioning must create the bootstrap owner or nobody could sign in.
    if (!args.ownerPassword) {
      throw itamError(
        "BAD_REQUEST",
        "An owner password is required when Microsoft Entra single sign-on is not added.",
      );
    }
    validateOwnerPassword(args.ownerPassword, contact.primaryContactEmail ?? "");
  }

  const companyId = await ctx.db.insert("tenants", {
    slug,
    name,
    brandName: name,
    status: "active",
    ...(entra ? { entraDirectoryId: entra.tenantId } : {}),
    ssoAddonEnabled: ssoEnabled,
    primaryColor: requireColor(args.primaryColor, DEFAULT_PRIMARY_COLOR),
    accentColor: requireColor(args.accentColor, DEFAULT_ACCENT_COLOR),
    ...contact,
    ...(args.plan ? { plan: args.plan } : {}),
    ...(userLimit !== undefined ? { userLimit } : {}),
    ...(assetLimit !== undefined ? { assetLimit } : {}),
    createdAt: now,
    updatedAt: now,
  });

  if (entra) {
    await ctx.db.insert("integrationConfigs", {
      tenantId: companyId,
      provider: "entra",
      enabled: true,
      settingsJson: entra.settingsJson,
      secretEnvName: "MICROSOFT_CLIENT_SECRET",
      secretValue: entra.clientSecret,
      updatedAt: now,
    });
  }

  let ownerUserId: Id<"users"> | undefined;
  if (!ssoEnabled && args.ownerPassword) {
    ownerUserId = await createBootstrapOwner(ctx, companyId, contact, args.ownerPassword, now);
    await ctx.db.patch(companyId, { ownerUserId, updatedAt: now });
  }

  const after = {
    slug,
    name,
    ssoAddonEnabled: ssoEnabled,
    ...(entra ? { entraDirectoryId: entra.tenantId, clientId: entra.clientId } : {}),
    ...contact,
    ...(args.plan ? { plan: args.plan } : {}),
    ...(ownerUserId ? { ownerUserId } : {}),
  };
  await writeAudit(ctx, {
    tenantId: companyId,
    ...(options.actorOperatorId ? { actorOperatorId: options.actorOperatorId } : {}),
    ...(ownerUserId ? { actorUserId: ownerUserId } : {}),
    action: "tenant.provisioned",
    entityTable: "tenants",
    entityId: companyId,
    afterJson: JSON.stringify(after),
  });
  return { slug, url: publicCompanyUrl(slug, options.apexDomain), ssoAddonEnabled: ssoEnabled };
}

export function validateOwnerPassword(password: string, email: string) {
  if (password.length < 12 || password.length > 128) {
    throw itamError("BAD_REQUEST", "Owner password must be 12–128 characters.");
  }
  if (email && password.toLowerCase() === email.toLowerCase()) {
    throw itamError("BAD_REQUEST", "Choose a password that is not the owner email.");
  }
}

async function createBootstrapOwner(
  ctx: MutationCtx,
  companyId: Id<"tenants">,
  contact: { primaryContactName?: string; primaryContactEmail?: string },
  ownerPassword: string,
  now: number,
) {
  const email = contact.primaryContactEmail;
  const displayName = contact.primaryContactName;
  if (!email || !displayName) {
    throw itamError("BAD_REQUEST", "A primary contact name and email are required to create the first sign-in.");
  }
  await seedSystemRoles(ctx);
  const admin = await ctx.db.query("roles").withIndex("by_key", (q) => q.eq("key", "admin")).unique();
  if (!admin) {
    throw itamError("MISCONFIGURED", "The Admin role is not available.");
  }
  const pendingId = `pending:${companyId}:${now}:${Math.floor(Math.random() * 1e9)}`;
  const userId = await ctx.db.insert("users", {
    tenantId: companyId,
    betterAuthUserId: pendingId,
    email,
    displayName,
    lifecycle: "active",
    accountEnabled: true,
    isArchived: false,
    // Direct grants need no directory sync, so access is settled at creation.
    lastMembershipSyncAt: now,
    createdAt: now,
    updatedAt: now,
  });
  await ctx.db.insert("companyCredentials", {
    tenantId: companyId,
    userId,
    email,
    passwordHash: await hashPassword(ownerPassword),
    passwordSetAt: now,
    createdAt: now,
    updatedAt: now,
  });
  await ctx.db.insert("userRoleGrants", {
    tenantId: companyId,
    userId,
    roleId: admin._id,
    source: "signup_bootstrap",
    locationScope: "all",
    grantedAt: now,
  });
  await writeAudit(ctx, {
    tenantId: companyId,
    actorUserId: userId,
    action: "auth.signup_admin_granted",
    entityTable: "users",
    entityId: userId,
    metadataJson: JSON.stringify({ source: "signup_bootstrap", signIn: "password" }),
  });
  await writeAudit(ctx, {
    tenantId: companyId,
    actorUserId: userId,
    action: "owner.assigned",
    entityTable: "tenants",
    entityId: companyId,
    afterJson: JSON.stringify({ source: "signup_bootstrap" }),
  });
  return userId;
}

function contactFields(name: string | undefined, email: string | undefined) {
  const primaryContactName = name?.trim() ?? "";
  const primaryContactEmail = email?.trim().toLowerCase() ?? "";
  if (primaryContactName && (primaryContactName.length < 2 || primaryContactName.length > 80)) {
    throw itamError("BAD_REQUEST", "Primary contact name must be 2–80 characters.");
  }
  if (
    primaryContactEmail &&
    (!primaryContactEmail.includes("@") || primaryContactEmail.length > 120 || /\s/.test(primaryContactEmail))
  ) {
    throw itamError("BAD_REQUEST", "Primary contact email is not valid.");
  }
  return {
    ...(primaryContactName ? { primaryContactName } : {}),
    ...(primaryContactEmail ? { primaryContactEmail } : {}),
  };
}
