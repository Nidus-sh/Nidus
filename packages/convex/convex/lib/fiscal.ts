import { effectiveDepreciationMonths, normalizeCostCenter } from "@itam/shared";
import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import { personForUser } from "./assignees";
import { loadDirectorySettings } from "./directoryPeople";

type Reader = QueryCtx | MutationCtx;

/**
 * Depreciation life for each asset (#70): its category's months, else the
 * company's, else 36. Loads the company's categories once.
 */
export async function depreciationLookup(ctx: Reader, tenantId: Id<"tenants">) {
  const company = await ctx.db.get(tenantId);
  const byCategory = new Map<Id<"categories">, number>();
  for (const isArchived of [false, true]) {
    const rows = await ctx.db
      .query("categories")
      .withIndex("by_company_and_archived", (q) => q.eq("tenantId", tenantId).eq("isArchived", isArchived))
      .take(500);
    for (const row of rows) {
      byCategory.set(row._id, effectiveDepreciationMonths(row.depreciationMonths, company?.depreciationMonths));
    }
  }
  const companyMonths = effectiveDepreciationMonths(null, company?.depreciationMonths);
  return (asset: Pick<Doc<"assets">, "categoryId">) => byCategory.get(asset.categoryId) ?? companyMonths;
}

/**
 * Cost center charged for an asset: its own, else its holder's directory cost
 * center (only while the directory syncs cost centers). Null when neither.
 * The holder is today's holder, not the one at purchase.
 */
export async function costCenterResolver(ctx: Reader, tenantId: Id<"tenants">) {
  const settings = await loadDirectorySettings(ctx, tenantId);
  const byPerson = new Map<string, string | null>();
  const byUser = new Map<string, string | null>();
  const personCostCenter = (person: Doc<"directoryPeople"> | null) =>
    person && person.tenantId === tenantId ? normalizeCostCenter(person.costCenter) : null;
  return async (asset: Doc<"assets">): Promise<string | null> => {
    const own = normalizeCostCenter(asset.costCenter);
    if (own) return own;
    if (!settings.syncCostCenter) return null;
    if (asset.assigneePersonId) {
      const key = asset.assigneePersonId;
      if (!byPerson.has(key)) byPerson.set(key, personCostCenter(await ctx.db.get(asset.assigneePersonId)));
      return byPerson.get(key) ?? null;
    }
    if (asset.assigneeId) {
      const key = asset.assigneeId;
      if (!byUser.has(key)) byUser.set(key, personCostCenter(await personForUser(ctx, tenantId, asset.assigneeId)));
      return byUser.get(key) ?? null;
    }
    return null;
  };
}
