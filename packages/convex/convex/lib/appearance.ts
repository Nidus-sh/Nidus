import type { Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";

/** The caller's own color overrides for this company, or null when they follow the company branding. */
export async function appearanceFor(ctx: QueryCtx | MutationCtx, userId: Id<"users">, tenantId: Id<"tenants">) {
  const row = await ctx.db
    .query("userAppearance")
    .withIndex("by_user", (q) => q.eq("userId", userId))
    .unique();
  if (!row || row.tenantId !== tenantId || (!row.primaryColor && !row.accentColor)) {
    return null;
  }
  return { primaryColor: row.primaryColor ?? null, accentColor: row.accentColor ?? null };
}
