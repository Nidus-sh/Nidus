/**
 * Push notification devices (APNs on iOS, FCM on Android). The app registers its
 * device token after the person allows notifications; the alert dispatcher
 * sends to every active device of the notification's user.
 */
import { v } from "convex/values";
import { internalMutation, internalQuery, mutation } from "./_generated/server";
import { requireActor } from "./lib/access";
import { itamError } from "./lib/errors";

const APNS_TOKEN = /^[0-9a-f]{64,200}$/;
const FCM_TOKEN = /^[A-Za-z0-9:_-]{80,400}$/;
const BUNDLE_ID = /^[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)+$/;
const DEVICES_PER_USER = 10;

export const registerDevice = mutation({
  args: {
    token: v.string(),
    environment: v.union(v.literal("production"), v.literal("sandbox")),
    /** Sent by iOS 1.7 and later, and by the Expo mobile app. */
    bundleId: v.optional(v.string()),
    /** Defaults to "ios" for older iOS clients that do not pass platform. */
    platform: v.optional(v.union(v.literal("ios"), v.literal("android"))),
  },
  handler: async (ctx, args) => {
    const actor = await requireActor(ctx);
    const platform = args.platform ?? "ios";
    const token = platform === "android" ? args.token.trim() : args.token.trim().toLowerCase();
    const valid = platform === "android" ? FCM_TOKEN.test(token) : APNS_TOKEN.test(token);
    if (!valid) throw itamError("BAD_REQUEST", "That is not a device token.");
    const bundleId = args.bundleId?.trim();
    if (bundleId !== undefined && (bundleId.length > 155 || !BUNDLE_ID.test(bundleId))) {
      throw itamError("BAD_REQUEST", "That is not an app bundle id.");
    }
    const now = Date.now();
    const existing = await ctx.db
      .query("pushDevices")
      .withIndex("by_token", (q) => q.eq("token", token))
      .first();
    if (existing) {
      // A device moves to whoever signs in on it now.
      await ctx.db.patch(existing._id, {
        tenantId: actor.company._id,
        userId: actor.user._id,
        platform,
        environment: args.environment,
        bundleId,
        lastSeenAt: now,
        disabledAt: undefined,
      });
      return { registered: true };
    }
    const mine = await ctx.db
      .query("pushDevices")
      .withIndex("by_user", (q) => q.eq("userId", actor.user._id))
      .take(50);
    // Keep the newest few; the oldest registrations are usually reinstalled apps.
    for (const row of mine.sort((left, right) => right.lastSeenAt - left.lastSeenAt).slice(DEVICES_PER_USER - 1)) {
      await ctx.db.delete(row._id);
    }
    await ctx.db.insert("pushDevices", {
      tenantId: actor.company._id,
      userId: actor.user._id,
      token,
      platform,
      environment: args.environment,
      ...(bundleId ? { bundleId } : {}),
      createdAt: now,
      lastSeenAt: now,
    });
    return { registered: true };
  },
});

export const unregisterDevice = mutation({
  args: { token: v.string() },
  handler: async (ctx, args) => {
    const actor = await requireActor(ctx);
    const trimmed = args.token.trim();
    const row =
      (await ctx.db
        .query("pushDevices")
        .withIndex("by_token", (q) => q.eq("token", trimmed))
        .first()) ??
      (await ctx.db
        .query("pushDevices")
        .withIndex("by_token", (q) => q.eq("token", trimmed.toLowerCase()))
        .first());
    if (row && row.userId === actor.user._id) await ctx.db.delete(row._id);
    return { ok: true };
  },
});

/** The signed-in person's active devices, for `pushNode.sendTest`. */
export const testTargets = internalQuery({
  args: {},
  handler: async (ctx) => {
    const actor = await requireActor(ctx);
    const rows = await ctx.db
      .query("pushDevices")
      .withIndex("by_user", (q) => q.eq("userId", actor.user._id))
      .take(DEVICES_PER_USER);
    return rows
      .filter((row) => row.tenantId === actor.company._id && !row.disabledAt)
      .map((row) => ({
        token: row.token,
        platform: row.platform ?? ("ios" as const),
        environment: row.environment,
        bundleId: row.bundleId ?? null,
      }));
  },
});

/** APNs or FCM said these tokens are gone (410 Unregistered or BadDeviceToken). */
export const disableTokens = internalMutation({
  args: { tokens: v.array(v.string()) },
  handler: async (ctx, args) => {
    const now = Date.now();
    for (const token of args.tokens) {
      const row = await ctx.db
        .query("pushDevices")
        .withIndex("by_token", (q) => q.eq("token", token))
        .first();
      if (row) await ctx.db.patch(row._id, { disabledAt: now });
    }
    return null;
  },
});
