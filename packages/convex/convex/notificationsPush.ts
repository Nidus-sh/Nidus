import { buildFieldPushMessages } from "@itam/shared";
import { makeFunctionReference } from "convex/server";
import { v } from "convex/values";
import type { Id } from "./_generated/dataModel";
import { internalAction } from "./_generated/server";

const getForDispatch = makeFunctionReference<
  "query",
  { notificationId: Id<"notifications"> },
  {
    tenantId: Id<"tenants">;
    userId: Id<"users">;
    title: string;
    body: string;
    href: string | null;
  } | null
>("notifications:getForDispatch");

const tokensForUser = makeFunctionReference<
  "query",
  { tenantId: Id<"tenants">; userId: Id<"users"> },
  Array<{ expoPushToken: string }>
>("notifications:tokensForUser");

/** Sends via Expo only when EXPO_ACCESS_TOKEN is set. The in-app row already exists. */
export const dispatchPush = internalAction({
  args: { notificationId: v.id("notifications") },
  handler: async (ctx, args) => {
    const token = process.env.EXPO_ACCESS_TOKEN?.trim();
    if (!token) {
      return { sent: 0, skipped: "unconfigured" as const };
    }
    const notification = await ctx.runQuery(getForDispatch, args);
    if (!notification) {
      return { sent: 0, skipped: "missing" as const };
    }
    const tokens = await ctx.runQuery(tokensForUser, {
      tenantId: notification.tenantId,
      userId: notification.userId,
    });
    if (tokens.length === 0) {
      return { sent: 0, skipped: "no_tokens" as const };
    }
    const response = await fetch("https://exp.host/--/api/v2/push/send", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${token}`,
      },
      body: JSON.stringify(
        buildFieldPushMessages({
          tokens: tokens.map((row) => row.expoPushToken),
          title: notification.title,
          body: notification.body,
          href: notification.href,
          notificationId: args.notificationId,
        }),
      ),
    });
    return { sent: response.ok ? tokens.length : 0, ok: response.ok };
  },
});
