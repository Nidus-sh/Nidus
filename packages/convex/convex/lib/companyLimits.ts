import type { Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import { itamError } from "./errors";

type DbCtx = QueryCtx | MutationCtx;

/** A stored ceiling is a whole number in this range. Unset means no ceiling. */
export const COMPANY_LIMIT_MAX = 5000;

export function cleanCompanyLimit(value: number | null | undefined) {
  if (value === null || value === undefined) {
    return undefined;
  }
  if (!Number.isInteger(value) || value < 1 || value > COMPANY_LIMIT_MAX) {
    throw itamError("BAD_REQUEST", "A limit must be a whole number from 1 to 5000, or empty for no ceiling.");
  }
  return value;
}

export async function assertUnderAssetLimit(ctx: DbCtx, tenantId: Id<"tenants">) {
  const company = await ctx.db.get(tenantId);
  const limit = company?.assetLimit;
  if (limit === undefined) {
    return;
  }
  const rows = await ctx.db
    .query("assets")
    .withIndex("by_company_and_archived", (q) => q.eq("tenantId", tenantId).eq("isArchived", false))
    .take(limit + 1);
  if (rows.length >= limit) {
    throw itamError("BAD_REQUEST", "This company has reached its asset limit.");
  }
}

export async function assertUnderUserLimit(ctx: DbCtx, tenantId: Id<"tenants">) {
  const company = await ctx.db.get(tenantId);
  const limit = company?.userLimit;
  if (limit === undefined) {
    return;
  }
  const rows = await ctx.db
    .query("users")
    .withIndex("by_tenant", (q) => q.eq("tenantId", tenantId))
    .take(COMPANY_LIMIT_MAX);
  const active = rows.filter((user) => !user.isArchived && user.accountEnabled).length;
  if (active >= limit) {
    throw itamError("BAD_REQUEST", "This company has reached its user limit.");
  }
}
