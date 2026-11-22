import {
  DEFAULT_ACCENT_COLOR,
  DEFAULT_PRIMARY_COLOR,
  DEMO_COMPANY_SLUG,
  DEMO_REVIEW_EMAIL,
  LOCAL_PREVIEW_SLUG,
  PRODUCT_NAME,
  isCompanySlug,
  isReservedCompanySlug,
  normalizeCompanySlug,
  normalizeHexColor,
} from "@itam/shared";
import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import { itamError } from "./errors";
import { storedFileUrl } from "./files";

type Reader = QueryCtx | MutationCtx;

export async function companyBySlug(ctx: Reader, slug: string) {
  const normalized = normalizeCompanySlug(slug);
  if (!normalized) {
    return null;
  }
  return await ctx.db
    .query("tenants")
    .withIndex("by_slug", (q) => q.eq("slug", normalized))
    .unique();
}

export async function companyByDirectory(ctx: Reader, directoryId: string) {
  return await ctx.db
    .query("tenants")
    .withIndex("by_entra_directory", (q) => q.eq("entraDirectoryId", directoryId))
    .unique();
}

/** Where the company's logo is stored: R2 key (new) or Convex storage (legacy). */
export function logoFileRef(company: Doc<"tenants">) {
  return { fileKey: company.logoFileKey, storageId: company.logoStorageId, contentType: company.logoContentType };
}

/** Where the company's uploaded favicon is stored: R2 key (new) or Convex storage (legacy). */
export function faviconFileRef(company: Doc<"tenants">) {
  return { fileKey: company.faviconFileKey, storageId: company.faviconStorageId, contentType: company.faviconContentType };
}

export async function brandingFor(ctx: Reader, company: Doc<"tenants">) {
  const logoUrl = await storedFileUrl(ctx, logoFileRef(company));
  return {
    id: company._id,
    slug: company.slug,
    name: company.name,
    brandName: company.brandName,
    primaryColor: company.primaryColor,
    accentColor: company.accentColor,
    logoUrl,
    logoBackgroundColor: company.logoBackgroundColor ?? null,
    ...(await faviconFor(ctx, company)),
  };
}

/**
 * The company's tab icon. `faviconUrl` is the uploaded favicon; when there is
 * none and `faviconUseLogo` is on, the web app uses the logo instead, and
 * otherwise the default Nidus icon.
 */
export async function faviconFor(ctx: Reader, company: Doc<"tenants">) {
  const faviconUrl = await storedFileUrl(ctx, faviconFileRef(company));
  return {
    faviconUrl,
    faviconBackgroundColor: company.faviconBackgroundColor ?? null,
    faviconUseLogo: company.faviconUseLogo ?? true,
  };
}

/** The public demo company (demo.ts). A released old demo no longer matches. */
export function isDemoCompany(company: Pick<Doc<"tenants">, "slug">) {
  return company.slug === DEMO_COMPANY_SLUG;
}

/**
 * This person gets the demo experience: the shared demo user. The App Review
 * account is in the demo company but is treated as a normal company user.
 */
export function isDemoSession(company: Pick<Doc<"tenants">, "slug">, user: Pick<Doc<"users">, "email"> | null) {
  return isDemoCompany(company) && user?.email?.toLowerCase() !== DEMO_REVIEW_EMAIL;
}

export function requireSlug(value: string) {
  const slug = normalizeCompanySlug(value);
  if (isReservedCompanySlug(slug) || slug === DEMO_COMPANY_SLUG) {
    throw itamError("BAD_REQUEST", "That subdomain is reserved.");
  }
  if (!isCompanySlug(slug)) {
    throw itamError(
      "BAD_REQUEST",
      "Company slug must be lowercase letters, numbers, and hyphens.",
    );
  }
  return slug;
}

/** A logo background: null/empty clears it (transparent); otherwise strict hex. */
export function requireLogoBackground(value: string | null, label = "Logo background"): string | null {
  const trimmed = value?.trim() ?? "";
  if (!trimmed) {
    return null;
  }
  if (!/^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.test(trimmed)) {
    throw itamError("BAD_REQUEST", `${label} must be a hex color like #ffffff or #fff.`);
  }
  return normalizeHexColor(trimmed);
}

export function requireColor(value: string | undefined, fallback: string) {
  const trimmed = value?.trim() ?? "";
  if (!trimmed) {
    return normalizeHexColor(fallback) ?? fallback;
  }
  const color = normalizeHexColor(trimmed);
  if (!color) {
    throw itamError("BAD_REQUEST", "Brand colors must be hex values like #18181b.");
  }
  return color;
}

export async function ensureDirectoryCompany(
  ctx: MutationCtx,
  directoryId: string,
  name?: string,
) {
  const existing = await companyByDirectory(ctx, directoryId);
  if (existing) {
    return existing;
  }
  const now = Date.now();
  const base = `co-${directoryId.replace(/-/g, "").slice(0, 12).toLowerCase()}`;
  let slug = base;
  let suffix = 2;
  while (await companyBySlug(ctx, slug)) {
    slug = `${base}-${suffix}`;
    suffix += 1;
    if (suffix > 20) {
      throw itamError("BAD_REQUEST", "A company slug could not be reserved.");
    }
  }
  const companyId = await ctx.db.insert("tenants", {
    slug,
    name: name?.trim() || "Organization",
    brandName: name?.trim() || PRODUCT_NAME,
    status: "active",
    entraDirectoryId: directoryId,
    primaryColor: DEFAULT_PRIMARY_COLOR,
    accentColor: DEFAULT_ACCENT_COLOR,
    createdAt: now,
    updatedAt: now,
  });
  const company = await ctx.db.get(companyId);
  if (!company) {
    throw itamError("BAD_REQUEST", "The company could not be saved.");
  }
  return company;
}

export async function ensurePreviewCompany(ctx: MutationCtx) {
  const existing = await companyBySlug(ctx, LOCAL_PREVIEW_SLUG);
  if (existing) {
    return existing;
  }
  const now = Date.now();
  const companyId = await ctx.db.insert("tenants", {
    slug: LOCAL_PREVIEW_SLUG,
    name: "Local preview",
    brandName: PRODUCT_NAME,
    status: "active",
    primaryColor: DEFAULT_PRIMARY_COLOR,
    accentColor: DEFAULT_ACCENT_COLOR,
    createdAt: now,
    updatedAt: now,
  });
  const company = await ctx.db.get(companyId);
  if (!company) {
    throw itamError("BAD_REQUEST", "The local preview company could not be saved.");
  }
  return company;
}

export async function requireCompanyDoc<T extends { tenantId: Id<"tenants"> }>(
  doc: T | null,
  tenantId: Id<"tenants">,
  message: string,
) {
  if (!doc || doc.tenantId !== tenantId) {
    throw itamError("NOT_FOUND", message);
  }
  return doc;
}
