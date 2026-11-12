import {
  COMPANY_FEATURE_DETAILS,
  DEFAULT_DISTANCE_UNIT,
  effectiveFeatures,
  type CompanyFeature,
  type DistanceUnit,
  type Permission,
} from "@itam/shared";
import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import { requireActor, requireAnyPermission, requirePermission } from "./access";
import { itamError } from "./errors";
import { loadLocationScope } from "./locationScope";

type Reader = QueryCtx | MutationCtx;

/**
 * Company modules (#86). Every module is off until a company admin turns it
 * on; while off, its functions reject on the server and its data is kept.
 */
export type CompanyModules = {
  row: Doc<"companyModules"> | null;
  features: CompanyFeature[];
  distanceUnit: DistanceUnit;
  entriesNeedProject: boolean;
  laborRateMinor: number | null;
  laborCurrency: string | null;
};

export async function loadModules(ctx: Reader, tenantId: Id<"tenants">): Promise<CompanyModules> {
  const row = await ctx.db
    .query("companyModules")
    .withIndex("by_tenant", (q) => q.eq("tenantId", tenantId))
    .unique();
  return {
    row,
    features: effectiveFeatures(row?.enabled),
    distanceUnit: row?.distanceUnit ?? DEFAULT_DISTANCE_UNIT,
    entriesNeedProject: row?.entriesNeedProject ?? false,
    laborRateMinor: row?.laborRateMinor ?? null,
    laborCurrency: row?.laborCurrency ?? null,
  };
}

export function hasFeature(modules: CompanyModules, feature: CompanyFeature) {
  return modules.features.includes(feature);
}

export function assertFeature(modules: CompanyModules, feature: CompanyFeature) {
  if (!hasFeature(modules, feature)) {
    throw itamError("FORBIDDEN", `${COMPANY_FEATURE_DETAILS[feature].label} is turned off for this company.`);
  }
}

/** Signed in, the module is on, and (optionally) a permission. */
export async function requireFeature(ctx: Reader, feature: CompanyFeature, permission?: Permission | Permission[]) {
  const access =
    permission === undefined
      ? await requireActor(ctx)
      : Array.isArray(permission)
        ? await requireAnyPermission(ctx, permission)
        : await requirePermission(ctx, permission);
  const modules = await loadModules(ctx, access.company._id);
  assertFeature(modules, feature);
  return { ...access, modules, scope: await loadLocationScope(ctx, access) };
}
