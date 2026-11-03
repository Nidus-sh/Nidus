import { isOrganizationTenantId } from "@itam/shared";
import { v } from "convex/values";
import { internalQuery, mutation, query } from "./_generated/server";
import { requirePermission } from "./lib/access";
import { signupPolicy } from "./lib/tenets";
import { companyByDirectory } from "./lib/company";
import { ssoAddonEnabled, ssoConfigured } from "./lib/sso";
import { saveCompanyEntraSettings } from "./lib/entraSave";
import {
  describeEntraSettings,
  INVALID_ENTRA_SETTINGS_MESSAGE,
  loadEntraAuthMaterial,
  loadEntraAuthMaterialForCompany,
  resolveOrganizationTenant,
  type PublicEntraSettings,
} from "./lib/entraSettings";

const publicSettingsValidator = v.object({
  source: v.union(v.literal("database"), v.literal("environment"), v.literal("unconfigured")),
  tenantId: v.union(v.string(), v.null()),
  clientId: v.union(v.string(), v.null()),
  authority: v.string(),
  scopes: v.array(v.string()),
  clientSecretConfigured: v.boolean(),
  clientSecretLast4: v.union(v.string(), v.null()),
  clientSecretUpdatedAt: v.union(v.number(), v.null()),
  updatedAt: v.union(v.number(), v.null()),
  redirectUri: v.union(v.string(), v.null()),
  redirectUris: v.array(v.string()),
  problem: v.union(v.string(), v.null()),
});

const runtimeValidator = v.union(
  v.null(),
  v.object({
    tenantId: v.string(),
    clientId: v.string(),
    clientSecret: v.string(),
    authority: v.string(),
    scopes: v.array(v.string()),
  }),
);

export const getSettings = query({
  args: {},
  returns: publicSettingsValidator,
  handler: async (ctx): Promise<PublicEntraSettings> => {
    const access = await requirePermission(ctx, "admin.access");
    const policy = await signupPolicy(ctx);
    return await describeEntraSettings(ctx, access.company, policy.apexDomain);
  },
});

export const updateSettings = mutation({
  args: {
    tenantId: v.string(),
    clientId: v.string(),
    clientSecret: v.optional(v.string()),
    authority: v.optional(v.string()),
    scopes: v.optional(v.array(v.string())),
  },
  returns: v.object({
    updatedAt: v.number(),
    clientSecretConfigured: v.boolean(),
    clientSecretLast4: v.union(v.string(), v.null()),
    clientSecretChange: v.union(v.literal("set"), v.literal("unchanged"), v.literal("cleared")),
  }),
  handler: async (ctx, args) => {
    const access = await requirePermission(ctx, "admin.access");
    return await saveCompanyEntraSettings(ctx, access.company, args, { actorUserId: access.user._id });
  },
});

/** Live credentials for Better Auth. Internal only: includes the client secret. */
export const readRuntime = internalQuery({
  args: { slug: v.optional(v.string()) },
  returns: runtimeValidator,
  handler: async (ctx, args) => {
    const material = args.slug
      ? await loadEntraAuthMaterialForCompany(ctx, args.slug)
      : await loadEntraAuthMaterial(ctx);
    if (material.status === "invalid") {
      throw new Error(INVALID_ENTRA_SETTINGS_MESSAGE);
    }
    if (material.status === "missing") {
      return null;
    }
    return {
      tenantId: material.config.tenantId,
      clientId: material.config.clientId,
      clientSecret: material.config.clientSecret,
      authority: material.config.authority,
      scopes: material.config.scopes,
    };
  },
});

/** Tenant used to accept or reject Microsoft tokens. Does not return secrets. */
export const readEffectiveTenant = internalQuery({
  args: { betterAuthUserId: v.optional(v.string()) },
  returns: v.object({
    status: v.union(
      v.literal("ready"),
      v.literal("missing"),
      v.literal("invalid"),
      v.literal("unlinked"),
    ),
    tenantId: v.union(v.string(), v.null()),
  }),
  handler: async (ctx, args) => {
    if (args.betterAuthUserId) {
      const user = await ctx.db
        .query("users")
        .withIndex("by_better_auth_user_id", (q) =>
          q.eq("betterAuthUserId", args.betterAuthUserId ?? ""),
        )
        .unique();
      if (!user) {
        // First Microsoft sign-in: no Nidus user row exists yet, so the
        // company is resolved from the token's `tid` (resolveSignInDirectory).
        return { status: "unlinked" as const, tenantId: null };
      }
      const company = await ctx.db.get(user.tenantId);
      const directoryId = company?.entraDirectoryId;
      if (directoryId && isOrganizationTenantId(directoryId)) {
        return { status: "ready" as const, tenantId: directoryId };
      }
      return { status: "missing" as const, tenantId: null };
    }
    const tenant = await resolveOrganizationTenant(ctx);
    if (tenant.status !== "ready") {
      return { status: tenant.status, tenantId: null };
    }
    return { status: "ready" as const, tenantId: tenant.tenantId };
  },
});

export const FIRST_SIGN_IN_REJECTED_MESSAGE =
  "This Microsoft directory is not linked to an active company with single sign-on enabled.";

/**
 * First Microsoft sign-in (no Nidus user row yet). The company is found from
 * the token's directory (`tid`). It must be active and have the SSO add-on
 * enabled and configured. The returned tenant id is the stored directory id;
 * the caller still runs the issuer check and applyDirectorySync.
 */
export const resolveSignInDirectory = internalQuery({
  args: { tid: v.string() },
  returns: v.union(
    v.object({ status: v.literal("ready"), tenantId: v.string() }),
    v.object({ status: v.literal("rejected"), message: v.string() }),
  ),
  handler: async (ctx, args) => {
    const tid = args.tid.trim();
    if (!isOrganizationTenantId(tid)) {
      return { status: "rejected" as const, message: FIRST_SIGN_IN_REJECTED_MESSAGE };
    }
    const company =
      (await companyByDirectory(ctx, tid)) ??
      (tid.toLowerCase() !== tid ? await companyByDirectory(ctx, tid.toLowerCase()) : null);
    const directoryId = company?.entraDirectoryId?.trim();
    if (
      !company ||
      !directoryId ||
      directoryId.toLowerCase() !== tid.toLowerCase() ||
      company.status !== "active" ||
      !ssoAddonEnabled(company) ||
      !ssoConfigured(company)
    ) {
      return { status: "rejected" as const, message: FIRST_SIGN_IN_REJECTED_MESSAGE };
    }
    return { status: "ready" as const, tenantId: directoryId };
  },
});
