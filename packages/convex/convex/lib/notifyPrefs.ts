import { DEFAULT_NOTIFICATION_PREFERENCES, type NotificationPreferences } from "@itam/shared";
import type { Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";

export async function preferencesRow(ctx: QueryCtx | MutationCtx, tenantId: Id<"tenants">, userId: Id<"users">) {
  const row = await ctx.db
    .query("notificationPreferences")
    .withIndex("by_user", (q) => q.eq("userId", userId))
    .unique();
  return row && row.tenantId === tenantId ? row : null;
}

/** A person's alert settings, or the defaults when they never saved any. */
export async function loadPreferences(
  ctx: QueryCtx | MutationCtx,
  tenantId: Id<"tenants">,
  userId: Id<"users">,
): Promise<NotificationPreferences> {
  const row = await preferencesRow(ctx, tenantId, userId);
  if (!row) {
    return { ...DEFAULT_NOTIFICATION_PREFERENCES, mutedRules: [] };
  }
  return { digest: row.digest, email: row.email, push: row.push, mutedRules: row.mutedRules };
}
