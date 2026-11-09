import { v } from "convex/values";
import { query } from "./_generated/server";
import { identifyInCompany } from "./lib/identify";
import { inScope, requireAnyScoped } from "./lib/locationScope";

export const identify = query({
  args: { code: v.string() },
  handler: async (ctx, args) => {
    const access = await requireAnyScoped(ctx, ["assets.read", "inventory.read"]);
    const hits = await identifyInCompany(ctx, access.company._id, args.code);
    if (access.scope.all) return { matches: hits };
    // Location scope (#66): only what the person could open from a list.
    const matches = [];
    for (const hit of hits) {
      if (hit.kind === "location") {
        if (inScope(access.scope, hit.locationId)) matches.push(hit);
      } else if (hit.kind === "asset") {
        const asset = await ctx.db.get(hit.assetId);
        if (asset && inScope(access.scope, asset.locationId)) matches.push(hit);
      } else {
        const balances = await ctx.db
          .query("stockBalances")
          .withIndex("by_item", (q) => q.eq("stockItemId", hit.stockItemId))
          .take(40);
        const own = balances.filter((row) => row.tenantId === access.company._id);
        if (own.length === 0 || own.some((row) => inScope(access.scope, row.locationId))) matches.push(hit);
      }
    }
    return { matches };
  },
});
