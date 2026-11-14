import {
  checkFaviconFile,
  DEFAULT_ACCENT_COLOR,
  DEFAULT_PRIMARY_COLOR,
  LEGACY_DEFAULT_ACCENT_COLOR,
  LEGACY_DEFAULT_PRIMARY_COLOR,
  LOCAL_PREVIEW_SLUG,
  OAUTH_STATE_TTL_MS,
  isCompanySlug,
  isReservedCompanySlug,
  normalizeCompanySlug,
} from "@itam/shared";
import { v } from "convex/values";
import { internalMutation, internalQuery, mutation, query } from "./_generated/server";
import { requirePermission } from "./lib/access";
import { writeAudit } from "./lib/audit";
import { brandingFor, companyBySlug, faviconFileRef, logoFileRef, requireColor, requireLogoBackground } from "./lib/company";
import { requireEntitlement } from "./lib/billing";
import { itamError } from "./lib/errors";
import { deleteStoredFile, discardUploaded, fileUploadUrl, resolveUpload, storedFileUrl, type UploadedFile } from "./lib/files";
import { provisionCompany } from "./lib/provisionCompany";
import { publicCompanyUrl, signupPolicy } from "./lib/tenets";

const brandingValidator = v.object({
  id: v.id("tenants"),
  slug: v.string(),
  name: v.string(),
  brandName: v.string(),
  primaryColor: v.string(),
  accentColor: v.string(),
  logoUrl: v.union(v.string(), v.null()),
  logoBackgroundColor: v.union(v.string(), v.null()),
  faviconUrl: v.union(v.string(), v.null()),
  faviconBackgroundColor: v.union(v.string(), v.null()),
  faviconUseLogo: v.boolean(),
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
    const company = access.company;
    if (brandName !== company.brandName || primaryColor !== company.primaryColor || accentColor !== company.accentColor) {
      // White-label branding is from Starter (#97); renaming the company is not.
      await requireEntitlement(ctx, company, "branding");
    }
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
    const access = await requirePermission(ctx, "admin.access");
    await requireEntitlement(ctx, access.company, "branding");
    return await fileUploadUrl(access.company._id, "branding");
  },
});

export const setLogo = mutation({
  /** `storageId` is what the upload returned: a signed R2 receipt (or a legacy Convex storage id). */
  args: { storageId: v.string() },
  handler: async (ctx, args) => {
    const access = await requirePermission(ctx, "admin.access");
    await requireEntitlement(ctx, access.company, "branding");
    const file = await resolveUpload(ctx, access.company._id, args.storageId, "branding");
    if (!file) {
      throw itamError("BAD_REQUEST", "Upload the logo before saving it.");
    }
    if (file.kind === "r2" && !file.contentType.startsWith("image/")) {
      await discardUploaded(ctx, file);
      throw itamError("BAD_REQUEST", "The logo must be an image.");
    }
    const previous = logoFileRef(access.company);
    await ctx.db.patch(access.company._id, {
      ...brandingFileFields("logo", file),
      updatedAt: Date.now(),
    });
    await deleteStoredFile(ctx, previous);
    await writeAudit(ctx, {
      tenantId: access.company._id,
      actorUserId: access.user._id,
      action: "admin.logo_updated",
      entityTable: "tenants",
      entityId: access.company._id,
    });
    return { logoUrl: await storedFileUrl(ctx, uploadedRef(file)) };
  },
});

/** Row fields that point a logo or favicon at an upload and clear the other storage. */
function brandingFileFields(slot: "logo" | "favicon", file: UploadedFile) {
  const fileKey = file.kind === "r2" ? file.fileKey : undefined;
  const storageId = file.kind === "convex" ? file.storageId : undefined;
  const contentType = file.kind === "r2" ? file.contentType : undefined;
  return slot === "logo"
    ? { logoFileKey: fileKey, logoStorageId: storageId, logoContentType: contentType }
    : { faviconFileKey: fileKey, faviconStorageId: storageId, faviconContentType: contentType };
}

function uploadedRef(file: UploadedFile) {
  return file.kind === "r2" ? { fileKey: file.fileKey } : { storageId: file.storageId };
}

/** Fill behind the logo tile. `null` (or empty) restores the transparent default. */
export const setLogoBackground = mutation({
  args: { color: v.union(v.string(), v.null()) },
  returns: v.object({ logoBackgroundColor: v.union(v.string(), v.null()) }),
  handler: async (ctx, args) => {
    const access = await requirePermission(ctx, "admin.access");
    await requireEntitlement(ctx, access.company, "branding");
    const color = requireLogoBackground(args.color);
    const previous = access.company.logoBackgroundColor ?? null;
    if (color === previous) {
      return { logoBackgroundColor: color };
    }
    await ctx.db.patch(access.company._id, {
      logoBackgroundColor: color ?? undefined,
      updatedAt: Date.now(),
    });
    await writeAudit(ctx, {
      tenantId: access.company._id,
      actorUserId: access.user._id,
      action: "admin.logo_background_updated",
      entityTable: "tenants",
      entityId: access.company._id,
      beforeJson: JSON.stringify({ logoBackgroundColor: previous }),
      afterJson: JSON.stringify({ logoBackgroundColor: color }),
    });
    return { logoBackgroundColor: color };
  },
});

export const removeLogo = mutation({
  args: {},
  returns: v.object({ logoUrl: v.null() }),
  handler: async (ctx) => {
    const access = await requirePermission(ctx, "admin.access");
    const previous = logoFileRef(access.company);
    if (!previous.fileKey && !previous.storageId) {
      return { logoUrl: null };
    }
    await ctx.db.patch(access.company._id, {
      logoStorageId: undefined,
      logoFileKey: undefined,
      logoContentType: undefined,
      updatedAt: Date.now(),
    });
    await deleteStoredFile(ctx, previous);
    await writeAudit(ctx, {
      tenantId: access.company._id,
      actorUserId: access.user._id,
      action: "admin.logo_removed",
      entityTable: "tenants",
      entityId: access.company._id,
    });
    return { logoUrl: null };
  },
});

/**
 * Sets the uploaded tab icon. The stored file's type and size are checked
 * against the same rules as the Branding form; a rejected upload is deleted.
 */
export const setFavicon = mutation({
  /** `storageId` is what the upload returned: a signed R2 receipt (or a legacy Convex storage id). */
  args: { storageId: v.string() },
  returns: v.union(
    v.object({ ok: v.literal(true), faviconUrl: v.union(v.string(), v.null()) }),
    v.object({ ok: v.literal(false), message: v.string() }),
  ),
  handler: async (ctx, args) => {
    const access = await requirePermission(ctx, "admin.access");
    await requireEntitlement(ctx, access.company, "branding");
    const file = await resolveUpload(ctx, access.company._id, args.storageId, "branding");
    if (!file) {
      return { ok: false as const, message: "That upload was not found. Try again." };
    }
    const check = checkFaviconFile({ contentType: file.contentType || undefined, size: file.size });
    if (!check.ok) {
      // Return instead of throwing so the rejected file is actually removed.
      await discardUploaded(ctx, file);
      return { ok: false as const, message: check.message };
    }
    const previous = faviconFileRef(access.company);
    const same =
      file.kind === "r2" ? previous.fileKey === file.fileKey : previous.storageId === file.storageId;
    if (same) {
      return { ok: true as const, faviconUrl: await storedFileUrl(ctx, uploadedRef(file)) };
    }
    await ctx.db.patch(access.company._id, {
      ...brandingFileFields("favicon", file),
      ...(file.kind === "r2" ? { faviconContentType: check.contentType } : {}),
      updatedAt: Date.now(),
    });
    await deleteStoredFile(ctx, previous);
    await writeAudit(ctx, {
      tenantId: access.company._id,
      actorUserId: access.user._id,
      action: "admin.favicon_updated",
      entityTable: "tenants",
      entityId: access.company._id,
      afterJson: JSON.stringify({ contentType: check.contentType, size: file.size }),
    });
    return { ok: true as const, faviconUrl: await storedFileUrl(ctx, uploadedRef(file)) };
  },
});

export const removeFavicon = mutation({
  args: {},
  returns: v.object({ faviconUrl: v.null() }),
  handler: async (ctx) => {
    const access = await requirePermission(ctx, "admin.access");
    const previous = faviconFileRef(access.company);
    if (!previous.fileKey && !previous.storageId) {
      return { faviconUrl: null };
    }
    await ctx.db.patch(access.company._id, {
      faviconStorageId: undefined,
      faviconFileKey: undefined,
      faviconContentType: undefined,
      updatedAt: Date.now(),
    });
    await deleteStoredFile(ctx, previous);
    await writeAudit(ctx, {
      tenantId: access.company._id,
      actorUserId: access.user._id,
      action: "admin.favicon_removed",
      entityTable: "tenants",
      entityId: access.company._id,
    });
    return { faviconUrl: null };
  },
});

/** Favicon fill (null = transparent) and whether the logo stands in when no favicon is uploaded. */
export const setFaviconOptions = mutation({
  args: { backgroundColor: v.union(v.string(), v.null()), useLogo: v.boolean() },
  returns: v.object({ faviconBackgroundColor: v.union(v.string(), v.null()), faviconUseLogo: v.boolean() }),
  handler: async (ctx, args) => {
    const access = await requirePermission(ctx, "admin.access");
    await requireEntitlement(ctx, access.company, "branding");
    const color = requireLogoBackground(args.backgroundColor, "Favicon background");
    const before = {
      faviconBackgroundColor: access.company.faviconBackgroundColor ?? null,
      faviconUseLogo: access.company.faviconUseLogo ?? true,
    };
    const after = { faviconBackgroundColor: color, faviconUseLogo: args.useLogo };
    if (before.faviconBackgroundColor === after.faviconBackgroundColor && before.faviconUseLogo === after.faviconUseLogo) {
      return after;
    }
    await ctx.db.patch(access.company._id, {
      faviconBackgroundColor: color ?? undefined,
      faviconUseLogo: args.useLogo,
      updatedAt: Date.now(),
    });
    await writeAudit(ctx, {
      tenantId: access.company._id,
      actorUserId: access.user._id,
      action: "admin.favicon_options_updated",
      entityTable: "tenants",
      entityId: access.company._id,
      beforeJson: JSON.stringify(before),
      afterJson: JSON.stringify(after),
    });
    return after;
  },
});

/**
 * What the web app's `/company-icon/<slug>` route serves as the tab icon for
 * a company host: the favicon, else the logo (when allowed), else nothing (the
 * route falls back to the Nidus icon). Public like `previewBySlug`, and it
 * also answers for the local preview company so local dev shows the icon.
 */
export const iconBySlug = query({
  args: { slug: v.string() },
  returns: v.union(
    v.object({
      url: v.string(),
      contentType: v.union(v.string(), v.null()),
      source: v.union(v.literal("favicon"), v.literal("logo")),
      backgroundColor: v.union(v.string(), v.null()),
      version: v.number(),
    }),
    v.null(),
  ),
  handler: async (ctx, args) => {
    const company = await companyBySlug(ctx, args.slug);
    if (!company || company.status !== "active") {
      return null;
    }
    const useLogo = company.faviconUseLogo ?? true;
    const favicon = faviconFileRef(company);
    const hasFavicon = Boolean(favicon.fileKey || favicon.storageId);
    const ref = hasFavicon ? favicon : useLogo ? logoFileRef(company) : null;
    if (!ref || (!ref.fileKey && !ref.storageId)) {
      return null;
    }
    const url = await storedFileUrl(ctx, ref);
    if (!url) {
      return null;
    }
    const contentType = ref.fileKey
      ? (ref.contentType ?? null)
      : ref.storageId
        ? ((await ctx.db.system.get(ref.storageId))?.contentType ?? null)
        : null;
    const source = hasFavicon ? ("favicon" as const) : ("logo" as const);
    return {
      url,
      contentType,
      source,
      backgroundColor: company.faviconBackgroundColor ?? null,
      version: company.updatedAt,
    };
  },
});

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
    entraDirectoryId: v.optional(v.string()),
    clientId: v.optional(v.string()),
    clientSecret: v.optional(v.string()),
    ssoAddonEnabled: v.optional(v.boolean()),
    ownerPassword: v.optional(v.string()),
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
    const created = await provisionCompany(ctx, args, { apexDomain: policy.apexDomain });
    return { slug: created.slug, url: created.url, ssoAddonEnabled: created.ssoAddonEnabled };
  },
});

/**
 * One-off (2026-11-06): move companies still on the old teal defaults
 * (#143531 / #1f8a7b, both untouched) to the graphite + amber defaults.
 * A company that changed either color keeps both. Idempotent; run with
 * `npx convex run tenants:migrateLegacyDefaultColors '{"dryRun":true}'` first.
 */
export const migrateLegacyDefaultColors = internalMutation({
  args: { dryRun: v.optional(v.boolean()) },
  returns: v.object({ migrated: v.array(v.string()), dryRun: v.boolean() }),
  handler: async (ctx, args) => {
    const dryRun = args.dryRun ?? false;
    const migrated: string[] = [];
    for (const company of await ctx.db.query("tenants").collect()) {
      if (
        company.primaryColor.toLowerCase() !== LEGACY_DEFAULT_PRIMARY_COLOR ||
        company.accentColor.toLowerCase() !== LEGACY_DEFAULT_ACCENT_COLOR
      ) {
        continue;
      }
      migrated.push(company.slug);
      if (dryRun) {
        continue;
      }
      await ctx.db.patch(company._id, {
        primaryColor: DEFAULT_PRIMARY_COLOR,
        accentColor: DEFAULT_ACCENT_COLOR,
        updatedAt: Date.now(),
      });
      await writeAudit(ctx, {
        tenantId: company._id,
        action: "admin.branding_default_migrated",
        entityTable: "tenants",
        entityId: company._id,
        beforeJson: JSON.stringify({ primaryColor: company.primaryColor, accentColor: company.accentColor }),
        afterJson: JSON.stringify({ primaryColor: DEFAULT_PRIMARY_COLOR, accentColor: DEFAULT_ACCENT_COLOR }),
      });
    }
    return { migrated, dryRun };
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
