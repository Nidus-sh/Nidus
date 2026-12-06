import type { Id } from "../_generated/dataModel";
import type { QueryCtx } from "../_generated/server";

/**
 * Most balance rows read for one stock item: one per location. The old cap of 40
 * dropped locations past the 40th from on-hand totals (#173). Matches the Public API.
 */
export const ITEM_BALANCE_CAP = 200;

/** One stock item's balances, one row per location. */
export function itemBalances(ctx: Pick<QueryCtx, "db">, stockItemId: Id<"stockItems">) {
  return ctx.db
    .query("stockBalances")
    .withIndex("by_item", (q) => q.eq("stockItemId", stockItemId))
    .take(ITEM_BALANCE_CAP);
}
