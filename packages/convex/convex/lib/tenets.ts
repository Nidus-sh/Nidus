import {
  companyUrl,
  defaultTenets,
  effectiveApexDomain,
  mergeTenets,
  normalizeCompanyOverride,
  normalizeTenets,
  tenetPatchError,
  type CompanyTenetOverride,
  type PlatformTenets,
} from "@itam/shared";
import { LOCAL_PREVIEW_SLUG } from "@itam/shared";
import type { Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import { itamError } from "./errors";

type Reader = QueryCtx | MutationCtx;

export async function loadGlobalTenets(ctx: Reader): Promise<PlatformTenets> {
  const row = await ctx.db
    .query("platformSettings")
    .withIndex("by_key", (q) => q.eq("key", "global"))
    .unique();
  if (!row) {
    return defaultTenets();
  }
  try {
    return normalizeTenets(JSON.parse(row.settingsJson));
  } catch {
    return defaultTenets();
  }
}

export async function loadCompanyOverride(ctx: Reader, tenantId: Id<"tenants">): Promise<CompanyTenetOverride> {
  const row = await ctx.db
    .query("platformTenetOverrides")
    .withIndex("by_company", (q) => q.eq("tenantId", tenantId))
    .unique();
  if (!row) {
    return {};
  }
  try {
    return normalizeCompanyOverride(JSON.parse(row.settingsJson));
  } catch {
    return {};
  }
}

export async function loadTenets(ctx: Reader, tenantId?: Id<"tenants">) {
  const global = await loadGlobalTenets(ctx);
  if (!tenantId) {
    return global;
  }
  return mergeTenets(global, await loadCompanyOverride(ctx, tenantId));
}

export function assertTenetPatch(value: unknown) {
  const error = tenetPatchError(value);
  if (error) {
    throw itamError("BAD_REQUEST", error);
  }
}

export async function signupPolicy(ctx: Reader) {
  const tenets = await loadGlobalTenets(ctx);
  const companies = await ctx.db.query("tenants").take(8);
  const customers = companies.filter((company) => company.slug !== LOCAL_PREVIEW_SLUG);
  let enabled: boolean;
  if (tenets.signup.publicEnabled === null) {
    enabled = process.env.ITAM_SIGNUP_ENABLED?.trim() === "true" || customers.length === 0;
  } else {
    enabled = tenets.signup.publicEnabled;
  }
  const apexDomain = effectiveApexDomain(tenets.signup.apexDomain);
  return { enabled, apexDomain, tenets };
}

export function publicCompanyUrl(slug: string, apexDomain: string) {
  return companyUrl(slug, apexDomain, process.env.SITE_URL ?? null);
}
