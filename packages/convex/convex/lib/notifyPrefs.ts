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

/** Whether the workspace owner still wants trial and grant ending reminders. */
export async function wantsBillingEmails(ctx: QueryCtx | MutationCtx, tenantId: Id<"tenants">, userId: Id<"users">) {
  const row = await preferencesRow(ctx, tenantId, userId);
  return row?.billingEmails !== false;
}

/** Whether a list from an emailed unsubscribe link is on for this person. */
export async function listSubscribed(
  ctx: QueryCtx | MutationCtx,
  tenantId: Id<"tenants">,
  userId: Id<"users">,
  list: "alerts" | "digest" | "billing",
) {
  if (list === "billing") {
    return await wantsBillingEmails(ctx, tenantId, userId);
  }
  const prefs = await loadPreferences(ctx, tenantId, userId);
  return list === "alerts" ? prefs.email : prefs.digest;
}

/** Turns one emailed list off (or back on) without touching the other settings. */
export async function setListSubscribed(
  ctx: MutationCtx,
  tenantId: Id<"tenants">,
  userId: Id<"users">,
  list: "alerts" | "digest" | "billing",
  on: boolean,
) {
  const patch = list === "alerts" ? { email: on } : list === "digest" ? { digest: on } : { billingEmails: on };
  const row = await preferencesRow(ctx, tenantId, userId);
  if (row) {
    await ctx.db.patch(row._id, { ...patch, updatedAt: Date.now() });
    return;
  }
  await ctx.db.insert("notificationPreferences", {
    tenantId,
    userId,
    ...DEFAULT_NOTIFICATION_PREFERENCES,
    mutedRules: [],
    ...patch,
    updatedAt: Date.now(),
  });
}
