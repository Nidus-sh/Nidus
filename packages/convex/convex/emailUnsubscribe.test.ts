/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { afterEach, beforeEach, describe, expect, test } from "vitest";
import { api, internal } from "./_generated/api";
import { alertEmailExtras } from "./alertsDispatch";
import { readUnsubscribeToken, unsubscribeToken } from "./lib/email/unsubscribe";
import { alertEmail, NIDUS_BRAND, passwordResetEmail } from "./lib/email/templates";
import { loadPreferences } from "./lib/notifyPrefs";
import schema from "./schema";

const modules = import.meta.glob(["./**/*.ts", "!./**/*.test.ts", "!./auth.ts", "!./auth.config.ts", "!./convex.config.ts", "!./http.ts", "!./entra.ts"]);

const saved: Record<string, string | undefined> = {};
beforeEach(() => {
  for (const key of ["BETTER_AUTH_SECRET", "CONVEX_SITE_URL"]) saved[key] = process.env[key];
  process.env.BETTER_AUTH_SECRET = "test-secret-for-unsubscribe-links";
  process.env.CONVEX_SITE_URL = "https://example.convex.site";
});
afterEach(() => {
  for (const [key, value] of Object.entries(saved)) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
});

async function setup() {
  const t = convexTest(schema, modules);
  await t.mutation(api.authz.ensureSystemRoles, {});
  const { tenantId } = await t.mutation(internal.demo.provision, {});
  const userId = await t.run(async (ctx) => (await ctx.db.query("users").withIndex("by_tenant", (q) => q.eq("tenantId", tenantId)).first())!._id);
  return { t, tenantId, userId };
}

describe("unsubscribe tokens", () => {
  test("round-trip, and a changed list or signature is rejected", async () => {
    const token = (await unsubscribeToken("abc123", "digest"))!;
    expect(await readUnsubscribeToken(token)).toEqual({ userId: "abc123", list: "digest" });
    const [, mac] = token.split(".");
    const forged = `${Buffer.from("abc123.alerts").toString("base64url")}.${mac}`;
    expect(await readUnsubscribeToken(forged)).toBeNull();
    expect(await readUnsubscribeToken(`${token.slice(0, -2)}AA`)).toBeNull();
    expect(await readUnsubscribeToken("nope")).toBeNull();
  });

  test("no secret, no link", async () => {
    delete process.env.BETTER_AUTH_SECRET;
    expect(await unsubscribeToken("abc123", "alerts")).toBeNull();
  });
});

describe("unsubscribe flow", () => {
  test("the page turns one list off and back on; one-click turns it off", async () => {
    const { t, tenantId, userId } = await setup();
    const token = (await unsubscribeToken(userId, "alerts"))!;
    const info = await t.query(api.emails.unsubscribeInfo, { token });
    expect(info).toMatchObject({ ok: true, list: "alerts", subscribed: true });

    expect(await t.mutation(api.emails.setSubscription, { token, subscribed: false })).toEqual({ ok: true, subscribed: false });
    let prefs = await t.run((ctx) => loadPreferences(ctx, tenantId, userId));
    expect(prefs).toMatchObject({ email: false, digest: true, push: true });

    await t.mutation(api.emails.setSubscription, { token, subscribed: true });
    prefs = await t.run((ctx) => loadPreferences(ctx, tenantId, userId));
    expect(prefs.email).toBe(true);

    const digest = (await unsubscribeToken(userId, "digest"))!;
    expect(await t.mutation(internal.emails.unsubscribeOneClick, { token: digest })).toBe(true);
    prefs = await t.run((ctx) => loadPreferences(ctx, tenantId, userId));
    expect(prefs).toMatchObject({ email: true, digest: false });
    expect(await t.query(internal.emails.unsubscribePageUrl, { token: digest })).toContain("/unsubscribe?token=");
  });

  test("a bad token changes nothing", async () => {
    const { t } = await setup();
    expect(await t.query(api.emails.unsubscribeInfo, { token: "x.y" })).toEqual({ ok: false });
    expect(await t.mutation(api.emails.setSubscription, { token: "x.y", subscribed: false })).toEqual({ ok: false, subscribed: false });
  });
});

describe("email footers", () => {
  const bundle = {
    notificationId: "n1",
    userId: "u1",
    companyName: "Acme",
    title: "Low stock",
    body: "USB-C cables are low.",
    email: "a@acme.test",
    href: "/inventory",
    brand: NIDUS_BRAND,
    baseUrl: "https://acme.nidus.sh",
  };

  test("alert rule emails get an unsubscribe link and one-click headers", async () => {
    const extras = await alertEmailExtras({ ...bundle, ruleKey: "low_stock" });
    expect(extras.footer.unsubscribeUrl).toMatch(/^https:\/\/acme\.nidus\.sh\/unsubscribe\?token=/);
    expect(extras.footer.manageUrl).toBe("https://acme.nidus.sh/profile#notifications");
    expect(extras.headers?.["List-Unsubscribe"]).toMatch(/^<https:\/\/example\.convex\.site\/email\/unsubscribe\?token=.+>$/);
    expect(extras.headers?.["List-Unsubscribe-Post"]).toBe("List-Unsubscribe=One-Click");
    const rendered = alertEmail(NIDUS_BRAND, { title: bundle.title, body: bundle.body, link: null, footer: extras.footer });
    expect(rendered.html).toContain(">Unsubscribe</a>");
    expect(rendered.text).toContain("Unsubscribe: https://acme.nidus.sh/unsubscribe?token=");
  });

  test("approvals and other notices have settings but no unsubscribe", async () => {
    const extras = await alertEmailExtras({ ...bundle, ruleKey: "approval" });
    expect(extras.footer.unsubscribeUrl).toBeUndefined();
    expect(extras.headers).toBeUndefined();
  });

  test("account email explains itself and has no unsubscribe", () => {
    const rendered = passwordResetEmail(NIDUS_BRAND, { link: "https://nidus.sh/reset?t=1", ttlMs: 30 * 60_000, audience: "company" });
    expect(rendered.html).toContain("always sent");
    expect(rendered.html).not.toContain("Unsubscribe");
  });
});
