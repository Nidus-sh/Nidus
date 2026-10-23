import {
  DEFAULT_ACCENT_COLOR,
  DEFAULT_PRIMARY_COLOR,
  LOCAL_PREVIEW_SLUG,
  OAUTH_STATE_TTL_MS,
  isCompanySlug,
  isOrganizationTenantId,
  isReservedCompanySlug,
  normalizeCompanySlug,
} from "@itam/shared";
import { v } from "convex/values";
import { internalMutation, internalQuery, mutation, query } from "./_generated/server";
import { requirePermission } from "./lib/access";
import { writeAudit } from "./lib/audit";
import { brandingFor, companyByDirectory, companyBySlug, requireColor, requireSlug } from "./lib/company";
import { itamError } from "./lib/errors";
import { normalizeEntraWrite } from "./lib/entraSettings";
import { publicCompanyUrl, signupPolicy } from "./lib/tenets";

const brandingValidator = v.object({
  id: v.id("tenants"),
  slug: v.string(),
  name: v.string(),
  brandName: v.string(),
  primaryColor: v.string(),
  accentColor: v.string(),
  logoUrl: v.union(v.string(), v.null()),
});

export const previewBySlug = query({
  args: { slug: v.string() },
  returns: v.union(brandingValidator, v.null()),
  handler: async (ctx, args) => {
    const company = await companyBySlug(ctx, args.slug);
    if (!company || company.status !== "active" || company.slug === LOCAL_PREVIEW_SLUG) {
      return null;
    }
    return await brandingFor(ctx, company);
  },
});

export const updateBranding = mutation({
  args: {
    name: v.string(),
    brandName: v.string(),
    primaryColor: v.string(),
    accentColor: v.string(),
  },
  handler: async (ctx, args) => {
    const access = await requirePermission(ctx, "admin.access");
    const name = args.name.trim();
    const brandName = args.brandName.trim();
    if (name.length < 2 || name.length > 80 || brandName.length < 2 || brandName.length > 80) {
      throw itamError("BAD_REQUEST", "Company and brand names must be 2–80 characters.");
    }
    const primaryColor = requireColor(args.primaryColor, DEFAULT_PRIMARY_COLOR);
    const accentColor = requireColor(args.accentColor, DEFAULT_ACCENT_COLOR);
    const now = Date.now();
    await ctx.db.patch(access.company._id, {
      name,
      brandName,
      primaryColor,
      accentColor,
      updatedAt: now,
    });
    await writeAudit(ctx, {
      tenantId: access.company._id,
      actorUserId: access.user._id,
      action: "admin.branding_updated",
      entityTable: "tenants",
      entityId: access.company._id,
      afterJson: JSON.stringify({ name, brandName, primaryColor, accentColor }),
    });
    return { updatedAt: now };
  },
});

export const generateLogoUploadUrl = mutation({
  args: {},
  handler: async (ctx) => {
    await requirePermission(ctx, "admin.access");
    return await ctx.storage.generateUploadUrl();
  },
});

export const setLogo = mutation({
  args: { storageId: v.id("_storage") },
  handler: async (ctx, args) => {
    const access = await requirePermission(ctx, "admin.access");
    const previous = access.company.logoStorageId;
    await ctx.db.patch(access.company._id, {
      logoStorageId: args.storageId,
      updatedAt: Date.now(),
    });
    if (previous) {
      await ctx.storage.delete(previous);
    }
    await writeAudit(ctx, {
      tenantId: access.company._id,
      actorUserId: access.user._id,
      action: "admin.logo_updated",
      entityTable: "tenants",
      entityId: access.company._id,
    });
    return { logoUrl: await ctx.storage.getUrl(args.storageId) };
  },
});

function contactFields(name: string | undefined, email: string | undefined) {
  const primaryContactName = name?.trim() ?? "";
  const primaryContactEmail = email?.trim().toLowerCase() ?? "";
  if (primaryContactName && (primaryContactName.length < 2 || primaryContactName.length > 80)) {
    throw itamError("BAD_REQUEST", "Primary contact name must be 2–80 characters.");
  }
  if (primaryContactEmail && (!primaryContactEmail.includes("@") || primaryContactEmail.length > 120 || /\s/.test(primaryContactEmail))) {
    throw itamError("BAD_REQUEST", "Primary contact email is not valid.");
  }
  return {
    ...(primaryContactName ? { primaryContactName } : {}),
    ...(primaryContactEmail ? { primaryContactEmail } : {}),
  };
}

export const previewSignup = query({
  args: { name: v.string(), slug: v.string() },
  handler: async (ctx, args) => {
    const policy = await signupPolicy(ctx);
    const slug = normalizeCompanySlug(args.slug);
    if (isReservedCompanySlug(slug)) {
      return {
        ok: false as const,
        message: "That subdomain is reserved.",
        url: null,
        signupEnabled: policy.enabled,
      };
    }
    if (!isCompanySlug(slug)) {
      return {
        ok: false as const,
        message: "Company slug must be lowercase letters, numbers, and hyphens.",
        url: null,
        signupEnabled: policy.enabled,
      };
    }
    if (await companyBySlug(ctx, slug)) {
      return {
        ok: false as const,
        message: "That company slug is already in use.",
        url: null,
        signupEnabled: policy.enabled,
      };
    }
    return {
      ok: true as const,
      message: policy.enabled
        ? "This subdomain is available."
        : "Signup is closed. This is the address that would be reserved.",
      url: publicCompanyUrl(slug, policy.apexDomain),
      signupEnabled: policy.enabled,
    };
  },
});

export const provision = mutation({
  args: {
    name: v.string(),
    slug: v.string(),
    entraDirectoryId: v.string(),
    clientId: v.string(),
    clientSecret: v.string(),
    primaryColor: v.optional(v.string()),
    accentColor: v.optional(v.string()),
    primaryContactName: v.optional(v.string()),
    primaryContactEmail: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const policy = await signupPolicy(ctx);
    if (!policy.enabled) {
      throw itamError("FORBIDDEN", "Company signup is not enabled on this deployment.");
    }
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
    const companyId = await ctx.db.insert("tenants", {
      slug,
      name,
      brandName: name,
      status: "active",
      entraDirectoryId: entra.tenantId,
      primaryColor: requireColor(args.primaryColor, DEFAULT_PRIMARY_COLOR),
      accentColor: requireColor(args.accentColor, DEFAULT_ACCENT_COLOR),
      ...contact,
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
    await writeAudit(ctx, {
      tenantId: companyId,
      action: "tenant.provisioned",
      entityTable: "tenants",
      entityId: companyId,
      afterJson: JSON.stringify({
        slug,
        name,
        entraDirectoryId: entra.tenantId,
        clientId: entra.clientId,
        ...contact,
      }),
    });
    return { slug, url: publicCompanyUrl(slug, policy.apexDomain) };
  },
});

export const rememberSignInState = internalMutation({
  args: { state: v.string(), slug: v.string() },
  handler: async (ctx, args) => {
    const slug = args.slug.trim().toLowerCase();
    const state = args.state.trim();
    if (!state || state.length > 200 || !slug) {
      return { saved: false };
    }
    const existing = await ctx.db
      .query("signInStates")
      .withIndex("by_state", (q) => q.eq("state", state))
      .unique();
    if (existing) {
      return { saved: true };
    }
    await ctx.db.insert("signInStates", { state, slug, createdAt: Date.now() });
    return { saved: true };
  },
});

export const slugForSignInState = internalQuery({
  args: { state: v.string() },
  returns: v.object({ slug: v.union(v.string(), v.null()) }),
  handler: async (ctx, args) => {
    const row = await ctx.db
      .query("signInStates")
      .withIndex("by_state", (q) => q.eq("state", args.state))
      .unique();
    if (!row || Date.now() - row.createdAt > OAUTH_STATE_TTL_MS) {
      return { slug: null };
    }
    return { slug: row.slug };
  },
});
