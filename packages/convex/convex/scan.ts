import { v } from "convex/values";
import { query } from "./_generated/server";
import { requireAnyPermission } from "./lib/access";
import { identifyInCompany } from "./lib/identify";

export const identify = query({
  args: { code: v.string() },
  handler: async (ctx, args) => {
    const access = await requireAnyPermission(ctx, ["assets.read", "inventory.read"]);
    const matches = await identifyInCompany(ctx, access.company._id, args.code);
    return { matches };
  },
});
