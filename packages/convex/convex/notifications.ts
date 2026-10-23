import { LIST_CAP } from "@itam/shared";
import { v } from "convex/values";
import { internalQuery, mutation, query } from "./_generated/server";
import { requirePermission } from "./lib/access";
import { requireCompanyDoc } from "./lib/company";
import { itamError } from "./lib/errors";
import { emailOutbound, notifyDryRun, pushConfigured } from "./lib/notifyMode";

export const listMine = query({
  args: {},
  handler: async (ctx) => {
    const access = await requirePermission(ctx, "notifications.read");
    const rows = await ctx.db
      .query("notifications")
      .withIndex("by_user", (q) => q.eq("userId", access.user._id))
      .order("desc")
      .take(LIST_CAP);
    return {
      notifications: rows
        .filter((row) => row.tenantId === access.company._id)
        .map((row) => ({
          id: row._id,
          title: row.title,
          body: row.body,
          href: row.href ?? null,
          severity: row.severity,
          channel: row.channel,
          ruleKey: row.ruleKey ?? null,
          isRead: row.isRead,
          createdAt: row.createdAt,
        })),
    };
  },
});

export const markRead = mutation({
  args: { notificationId: v.id("notifications") },
  handler: async (ctx, args) => {
    const access = await requirePermission(ctx, "notifications.read");
    const row = await requireCompanyDoc(
      await ctx.db.get(args.notificationId),
      access.company._id,
      "Notification was not found.",
    );
    if (row.userId !== access.user._id) {
      throw itamError("NOT_FOUND", "Notification was not found.");
    }
    if (!row.isRead) {
      await ctx.db.patch(row._id, { isRead: true, readAt: Date.now() });
    }
    return { notificationId: row._id };
  },
});

export const deliveryMode = query({
  args: {},
  handler: async (ctx) => {
    await requirePermission(ctx, "notifications.read");
    const mode = notifyDryRun() ?? "live";
    return {
      mode,
      push: pushConfigured() ? ("live" as const) : mode === "fixtures" ? ("dry_run" as const) : ("unconfigured" as const),
      email: emailOutbound().configured
        ? ("live" as const)
        : mode === "fixtures"
          ? ("dry_run" as const)
          : ("unconfigured" as const),
    };
  },
});

export const registerPushToken = mutation({
  args: {
    expoPushToken: v.string(),
    platform: v.union(v.literal("ios"), v.literal("android"), v.literal("unknown")),
  },
  handler: async (ctx, args) => {
    const access = await requirePermission(ctx, "notifications.read");
    const expoPushToken = args.expoPushToken.trim();
    if (!/^Expo(nent)?PushToken\[.+\]$/.test(expoPushToken) || expoPushToken.length > 200) {
      return { saved: false as const, reason: "invalid_token" as const };
    }
    const now = Date.now();
    const existing = await ctx.db
      .query("pushTokens")
      .withIndex("by_token", (q) => q.eq("expoPushToken", expoPushToken))
      .unique();
    if (existing) {
      await ctx.db.patch(existing._id, {
        tenantId: access.company._id,
        userId: access.user._id,
        platform: args.platform,
        updatedAt: now,
        disabledAt: undefined,
      });
    } else {
      await ctx.db.insert("pushTokens", {
        tenantId: access.company._id,
        userId: access.user._id,
        expoPushToken,
        platform: args.platform,
        updatedAt: now,
      });
    }
    return { saved: true as const };
  },
});

export const getForDispatch = internalQuery({
  args: { notificationId: v.id("notifications") },
  handler: async (ctx, args) => {
    const row = await ctx.db.get(args.notificationId);
    if (!row) {
      return null;
    }
    return {
      tenantId: row.tenantId,
      userId: row.userId,
      title: row.title,
      body: row.body,
      href: row.href ?? null,
    };
  },
});

export const tokensForUser = internalQuery({
  args: { tenantId: v.id("tenants"), userId: v.id("users") },
  handler: async (ctx, args) => {
    const rows = await ctx.db
      .query("pushTokens")
      .withIndex("by_company_and_user", (q) =>
        q.eq("tenantId", args.tenantId).eq("userId", args.userId),
      )
      .take(5);
    return rows
      .filter((row) => !row.disabledAt)
      .map((row) => ({ expoPushToken: row.expoPushToken }));
  },
});
