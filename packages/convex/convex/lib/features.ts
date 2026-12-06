import {
  COMPANY_FEATURE_DETAILS,
  DEFAULT_DISTANCE_UNIT,
  effectiveFeatures,
  featuresAllowedByPlan,
  type CompanyFeature,
  type DistanceUnit,
  type Permission,
} from "@itam/shared";
import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import { requireActor, requireAnyPermission, requirePermission } from "./access";
import { entitlementsForTenant } from "./billing";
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
  // A module the plan does not include is off whatever the switch says (#97).
  const entitlements = await entitlementsForTenant(ctx, tenantId);
  const switched = effectiveFeatures(row?.enabled, row?.disabled);
  return {
    row,
    features: entitlements ? featuresAllowedByPlan(switched, entitlements) : switched,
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
  // The module comes first, so "turned off" wins over the missing permission it causes.
  const actor = await requireActor(ctx);
  const modules = await loadModules(ctx, actor.company._id);
  assertFeature(modules, feature);
  const access =
    permission === undefined
      ? actor
      : Array.isArray(permission)
        ? await requireAnyPermission(ctx, permission)
        : await requirePermission(ctx, permission);
  return { ...access, modules, scope: await loadLocationScope(ctx, access) };
}

/** For modules with no permission of their own (invoices, receipts, exports, imports). */
export async function assertModuleOn(ctx: Reader, tenantId: Id<"tenants">, feature: CompanyFeature) {
  assertFeature(await loadModules(ctx, tenantId), feature);
}
