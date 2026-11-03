/// <reference types="vite/client" />
import { FIELD_PUSH_CHANNEL_ID, buildFieldPushMessages, fieldRouteForPush } from "@itam/shared";
import { convexTest } from "convex-test";
import { afterEach, describe, expect, test, vi } from "vitest";
import { api, internal } from "./_generated/api";
import schema from "./schema";

const modules = import.meta.glob([
  "./**/*.ts",
  "!./**/*.test.ts",
  "!./auth.ts",
  "!./auth.config.ts",
  "!./convex.config.ts",
  "!./http.ts",
  "!./entra.ts",
]);

const TENANT_A = "11111111-1111-4111-8111-111111111111";
const ADMIN_GROUP = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const ADMIN_OID = "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee";

describe("push tap routing", () => {
  test("asset links open the asset; everything else opens the inbox", () => {
    expect(fieldRouteForPush({ href: "/asset/k17abc123" })).toEqual({
      pathname: "/asset/[id]",
      params: { id: "k17abc123" },
    });
    expect(fieldRouteForPush({ href: "/assets/k17abc123?tab=photos" })).toEqual({
      pathname: "/asset/[id]",
      params: { id: "k17abc123" },
    });
    for (const href of ["/dashboard", "/reports", "/admin/integrations", "/admin/owner-recovery", "/platform"]) {
      expect(fieldRouteForPush({ href })).toEqual({ pathname: "/inbox" });
    }
    for (const data of [undefined, null, {}, { href: 7 }, { href: "" }, { href: "/asset/../admin" }, "x"]) {
      expect(fieldRouteForPush(data)).toEqual({ pathname: "/inbox" });
    }
  });

  test("every message carries the href and notification id", () => {
    const messages = buildFieldPushMessages({
      tokens: ["ExponentPushToken[a]", "ExponentPushToken[b]"],
      title: "Warranty",
      body: "Ends soon",
      href: "/asset/k1",
      notificationId: "n1",
    });
    expect(messages).toHaveLength(2);
    expect(messages[0]).toMatchObject({
      to: "ExponentPushToken[a]",
      data: { href: "/asset/k1", notificationId: "n1" },
      channelId: FIELD_PUSH_CHANNEL_ID,
      priority: "high",
    });
    expect(buildFieldPushMessages({ tokens: ["t"], title: "a", body: "b", notificationId: "n" })[0]!.data).toEqual({
      href: "",
      notificationId: "n",
    });
  });
});

describe("alert push dispatch", () => {
  afterEach(() => {
    delete process.env.EXPO_ACCESS_TOKEN;
    vi.unstubAllGlobals();
  });

  test("sends data.href and notificationId to Expo", async () => {
    process.env.MICROSOFT_TENANT_ID = TENANT_A;
    process.env.ITAM_BOOTSTRAP_ADMIN_GROUP_ID = ADMIN_GROUP;
    process.env.ITAM_SIGNUP_ENABLED = "true";
    const t = convexTest(schema, modules);
    await t.mutation(api.authz.ensureSystemRoles, {});
    await t.mutation(internal.authz.applyDirectorySync, {
      betterAuthUserId: "ba-admin",
      entraObjectId: ADMIN_OID,
      entraTenantId: TENANT_A,
      displayName: "Ada Admin",
      groupIds: [ADMIN_GROUP],
      source: "graph",
    });
    const admin = t.withIdentity({ subject: "ba-admin" });
    await admin.mutation(api.notifications.registerPushToken, {
      expoPushToken: "ExponentPushToken[test-device]",
      platform: "android",
    });
    const notificationId = await t.run(async (ctx) => {
      const user = (await ctx.db.query("users").collect())[0]!;
      const id = await ctx.db.insert("notifications", {
        tenantId: user.tenantId,
        userId: user._id,
        channel: "in_app",
        severity: "urgent",
        title: "Asset overdue",
        body: "Laptop LT-1 is overdue.",
        href: "/asset/k17fake",
        isRead: false,
        digestKey: "test",
        ruleKey: "test",
        createdAt: 1,
      });
      await ctx.db.insert("notificationDeliveries", {
        tenantId: user.tenantId,
        notificationId: id,
        userId: user._id,
        channel: "push",
        status: "queued",
        createdAt: 1,
        updatedAt: 1,
      });
      return id;
    });

    process.env.EXPO_ACCESS_TOKEN = "test-only-token";
    const fetchMock = vi.fn(async () => new Response("{}", { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    const result = await t.action(internal.alertsDispatch.dispatchDeliveries, { notificationId });
    expect(result.updated).toBe(1);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toContain("exp.host");
    const sent = JSON.parse(String(init.body)) as Array<{ to: string; data: { href: string; notificationId: string } }>;
    expect(sent).toEqual([
      expect.objectContaining({
        to: "ExponentPushToken[test-device]",
        data: { href: "/asset/k17fake", notificationId },
      }),
    ]);
    expect(fieldRouteForPush(sent[0]!.data)).toEqual({ pathname: "/asset/[id]", params: { id: "k17fake" } });
  });
});
