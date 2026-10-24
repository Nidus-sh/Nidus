import {
  DEFAULT_ACCENT_COLOR,
  DEFAULT_PRIMARY_COLOR,
  isOrganizationTenantId,
} from "@itam/shared";
import type { Id } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";
import { cleanCompanyLimit } from "./companyLimits";
import { companyByDirectory, companyBySlug, requireColor, requireSlug } from "./company";
import { writeAudit } from "./audit";
import { itamError } from "./errors";
import { normalizeEntraWrite } from "./entraSettings";
import { publicCompanyUrl } from "./tenets";

export async function provisionCompany(
  ctx: MutationCtx,
  args: {
    name: string;
    slug: string;
    entraDirectoryId: string;
    clientId: string;
    clientSecret: string;
    primaryColor?: string;
    accentColor?: string;
    primaryContactName?: string;
    primaryContactEmail?: string;
    plan?: "standard" | "internal";
    userLimit?: number | null;
    assetLimit?: number | null;
  },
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
  if (!isOrganizationTenantId(args.entraDirectoryId)) {
    throw itamError(
      "BAD_REQUEST",
      "Entra tenant id must be the organization directory GUID. common, organizations, and consumers are not allowed.",
    );
  }
  if (await companyByDirectory(ctx, args.entraDirectoryId.trim())) {
    throw itamError("BAD_REQUEST", "That Entra directory is already used by another company.");
  }
  const now = Date.now();
  const entra = normalizeEntraWrite(
    {
      tenantId: args.entraDirectoryId,
      clientId: args.clientId,
      clientSecret: args.clientSecret,
    },
    null,
    now,
  );
  const contact = contactFields(args.primaryContactName, args.primaryContactEmail);
  const userLimit = cleanCompanyLimit(args.userLimit);
  const assetLimit = cleanCompanyLimit(args.assetLimit);
  const companyId = await ctx.db.insert("tenants", {
    slug,
    name,
    brandName: name,
    status: "active",
    entraDirectoryId: entra.tenantId,
    primaryColor: requireColor(args.primaryColor, DEFAULT_PRIMARY_COLOR),
    accentColor: requireColor(args.accentColor, DEFAULT_ACCENT_COLOR),
    ...contact,
    ...(args.plan ? { plan: args.plan } : {}),
    ...(userLimit !== undefined ? { userLimit } : {}),
    ...(assetLimit !== undefined ? { assetLimit } : {}),
    createdAt: now,
    updatedAt: now,
  });
  await ctx.db.insert("integrationConfigs", {
    tenantId: companyId,
    provider: "entra",
    enabled: true,
    settingsJson: entra.settingsJson,
    secretEnvName: "MICROSOFT_CLIENT_SECRET",
    secretValue: entra.clientSecret,
    updatedAt: now,
  });
  const after = {
    slug,
    name,
    entraDirectoryId: entra.tenantId,
    clientId: entra.clientId,
    ...contact,
    ...(args.plan ? { plan: args.plan } : {}),
  };
  await writeAudit(ctx, {
    tenantId: companyId,
    ...(options.actorOperatorId ? { actorOperatorId: options.actorOperatorId } : {}),
    action: "tenant.provisioned",
    entityTable: "tenants",
    entityId: companyId,
    afterJson: JSON.stringify(after),
  });
  return { slug, url: publicCompanyUrl(slug, options.apexDomain) };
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
