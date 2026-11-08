import { LIST_CAP } from "@itam/shared";
import { paginationOptsValidator } from "convex/server";
import { v } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel";
import { internalQuery, mutation, query, type MutationCtx } from "./_generated/server";
import { requirePermission } from "./lib/access";
import { requireCompanyDoc } from "./lib/company";
import { itamError } from "./lib/errors";
import { emailOutbound, notifyDryRun, pushConfigured } from "./lib/notifyMode";

const UNREAD_COUNT_CAP = 99;
const MARK_ALL_BATCH = 200;

type InboxRow = Doc<"notifications">;

function inboxRow(row: InboxRow) {
  return {
    id: row._id,
    title: row.title,
    body: row.body,
    href: row.href ?? null,
    severity: row.severity,
    channel: row.channel,
    ruleKey: row.ruleKey ?? null,
    isRead: row.isRead,
    createdAt: row.createdAt,
  };
}

/** Load one of the signed-in user's own alerts, or fail as not found. */
async function ownNotification(ctx: MutationCtx, notificationId: Id<"notifications">) {
  const access = await requirePermission(ctx, "notifications.read");
  const row = await requireCompanyDoc(await ctx.db.get(notificationId), access.company._id, "Notification was not found.");
  if (row.userId !== access.user._id) {
    throw itamError("NOT_FOUND", "Notification was not found.");
  }
  return row;
}

/** Newest first, capped. Kept for the field app; the web inbox uses `inbox`. */
export const listMine = query({
  args: {},
  handler: async (ctx) => {
    const access = await requirePermission(ctx, "notifications.read");
    const rows = await ctx.db
      .query("notifications")
      .withIndex("by_company_user_created", (q) =>
        q.eq("tenantId", access.company._id).eq("userId", access.user._id),
      )
      .order("desc")
      .filter((q) => q.eq(q.field("dismissedAt"), undefined))
      .take(LIST_CAP);
    return { notifications: rows.map(inboxRow) };
  },
});

/** The web inbox. Paginated, newest first, dismissed alerts left out. */
export const inbox = query({
  args: {
    paginationOpts: paginationOptsValidator,
    view: v.union(v.literal("unread"), v.literal("all")),
  },
  handler: async (ctx, args) => {
    const access = await requirePermission(ctx, "notifications.read");
    const tenantId = access.company._id;
    const userId = access.user._id;
    const base =
      args.view === "unread"
        ? ctx.db
            .query("notifications")
            .withIndex("by_company_user_read", (q) => q.eq("tenantId", tenantId).eq("userId", userId).eq("isRead", false))
        : ctx.db
            .query("notifications")
            .withIndex("by_company_user_created", (q) => q.eq("tenantId", tenantId).eq("userId", userId));
    const result = await base
      .order("desc")
      .filter((q) => q.eq(q.field("dismissedAt"), undefined))
      .paginate({
        ...args.paginationOpts,
        numItems: Math.min(Math.max(args.paginationOpts.numItems, 1), 100),
      });
    return { ...result, page: result.page.map(inboxRow) };
  },
});

/** Unread count for the sidebar badge. Counts up to the cap, then reports `capped`. */
export const unreadCount = query({
  args: {},
  handler: async (ctx) => {
    const access = await requirePermission(ctx, "notifications.read");
    const rows = await ctx.db
      .query("notifications")
      .withIndex("by_company_user_read", (q) =>
        q.eq("tenantId", access.company._id).eq("userId", access.user._id).eq("isRead", false),
      )
      .filter((q) => q.eq(q.field("dismissedAt"), undefined))
      .take(UNREAD_COUNT_CAP + 1);
    return { count: Math.min(rows.length, UNREAD_COUNT_CAP), capped: rows.length > UNREAD_COUNT_CAP };
  },
});

export const markRead = mutation({
  args: { notificationId: v.id("notifications") },
  handler: async (ctx, args) => {
    const row = await ownNotification(ctx, args.notificationId);
    if (!row.isRead) {
      await ctx.db.patch(row._id, { isRead: true, readAt: Date.now() });
    }
    return { notificationId: row._id };
  },
});

export const markUnread = mutation({
  args: { notificationId: v.id("notifications") },
  handler: async (ctx, args) => {
    const row = await ownNotification(ctx, args.notificationId);
    if (row.isRead) {
      await ctx.db.patch(row._id, { isRead: false, readAt: undefined });
    }
    return { notificationId: row._id };
  },
});

/**
 * Marks up to one batch of unread alerts read. `remaining` is true when more
 * are left, so the client calls again; one transaction stays small.
 */
export const markAllRead = mutation({
  args: {},
  handler: async (ctx) => {
    const access = await requirePermission(ctx, "notifications.read");
    const rows = await ctx.db
      .query("notifications")
      .withIndex("by_company_user_read", (q) =>
        q.eq("tenantId", access.company._id).eq("userId", access.user._id).eq("isRead", false),
      )
      .take(MARK_ALL_BATCH + 1);
    const now = Date.now();
    for (const row of rows.slice(0, MARK_ALL_BATCH)) {
      await ctx.db.patch(row._id, { isRead: true, readAt: now });
    }
    return { marked: Math.min(rows.length, MARK_ALL_BATCH), remaining: rows.length > MARK_ALL_BATCH };
  },
});

/** Hides the alert from the inbox and marks it read. Undo with `restore`. */
export const dismiss = mutation({
  args: { notificationId: v.id("notifications") },
  handler: async (ctx, args) => {
    const row = await ownNotification(ctx, args.notificationId);
    const now = Date.now();
    await ctx.db.patch(row._id, {
      dismissedAt: row.dismissedAt ?? now,
      ...(row.isRead ? {} : { isRead: true, readAt: now }),
    });
    return { notificationId: row._id };
  },
});

export const restore = mutation({
  args: { notificationId: v.id("notifications") },
  handler: async (ctx, args) => {
    const row = await ownNotification(ctx, args.notificationId);
    if (row.dismissedAt !== undefined) {
      await ctx.db.patch(row._id, { dismissedAt: undefined });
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
