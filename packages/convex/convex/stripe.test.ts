/// <reference types="vite/client" />
import {
  billingStatusFromStripe,
  checkoutLookupKeys,
  encodeStripeForm,
  parseStripeLookupKey,
  readStripeSubscription,
  stripeCatalog,
  stripeKeyAllowed,
  stripeSignature,
  subscriptionItems,
  verifyStripeSignature,
} from "@itam/shared";
import { convexTest } from "convex-test";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { api, internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { totpCode } from "./lib/totp";
import schema from "./schema";

const modules = import.meta.glob(["./**/*.ts", "!./**/*.test.ts", "!./auth.ts", "!./auth.config.ts", "!./convex.config.ts", "!./http.ts", "!./entra.ts"]);

const DAY = 24 * 60 * 60 * 1000;
const WEBHOOK_SECRET = "whsec_test_secret";
const OPERATOR = "ops@nidus.example";

/* ---------------------------------- shared ---------------------------------- */

describe("catalog and lookup keys", () => {
  test("every plan and add-on has a monthly and yearly price at the catalog amount", () => {
    const catalog = stripeCatalog();
    // 3 plans and 3 add-ons, monthly and yearly, plus a metered overage price per plan and interval.
    expect(catalog).toHaveLength(18);
    expect(catalog.find((entry) => entry.lookupKey === "nidus_plan_starter_month")?.unitAmount).toBe(4900);
    expect(catalog.find((entry) => entry.lookupKey === "nidus_plan_business_year")?.unitAmount).toBe(299000);
    expect(catalog.find((entry) => entry.lookupKey === "nidus_addon_entra_year")?.unitAmount).toBe(20000);
    expect(catalog.some((entry) => entry.lookupKey.includes("enterprise") || entry.lookupKey.includes("free"))).toBe(false);
  });

  test("lookup keys round-trip; Business carries no add-ons", () => {
    expect(parseStripeLookupKey("nidus_addon_datto_month")).toEqual({ kind: "addon", addon: "datto", interval: "month" });
    expect(parseStripeLookupKey("nidus_plan_team_year")).toEqual({ kind: "plan", plan: "team", interval: "year" });
    expect(parseStripeLookupKey("nidus_plan_gold_year")).toBeNull();
    expect(parseStripeLookupKey(null)).toBeNull();
    expect(checkoutLookupKeys("team", "month", ["freshdesk", "entra"])).toEqual([
      "nidus_plan_team_month",
      "nidus_overage_team_month",
      "nidus_addon_entra_month",
      "nidus_addon_freshdesk_month",
    ]);
    expect(checkoutLookupKeys("business", "year", ["entra"])).toEqual(["nidus_plan_business_year", "nidus_overage_business_year"]);
    expect(subscriptionItems(["nidus_plan_team_year", "nidus_addon_datto_year", "price_custom"])).toEqual({
      plan: "team",
      interval: "year",
      addons: ["datto"],
    });
  });

  test("Stripe statuses map to ours; incomplete keeps what the company had", () => {
    expect(billingStatusFromStripe("trialing")).toBe("trialing");
    expect(billingStatusFromStripe("active")).toBe("active");
    expect(billingStatusFromStripe("unpaid")).toBe("past_due");
    expect(billingStatusFromStripe("paused")).toBe("canceled");
    expect(billingStatusFromStripe("incomplete_expired")).toBe("canceled");
    expect(billingStatusFromStripe("incomplete")).toBeNull();
  });

  test("reads the period end from items (basil) or the subscription", () => {
    const snapshot = readStripeSubscription({
      id: "sub_1",
      customer: { id: "cus_1" },
      status: "active",
      cancel_at_period_end: true,
      trial_end: null,
      items: { data: [{ id: "si_1", price: { lookup_key: "nidus_plan_team_month" }, current_period_end: 1_800_000_000 }] },
    });
    expect(snapshot).toEqual({
      id: "sub_1",
      customer: "cus_1",
      status: "active",
      cancelAtPeriodEnd: true,
      trialEnd: null,
      currentPeriodEnd: 1_800_000_000,
      lookupKeys: ["nidus_plan_team_month"],
    });
    expect(readStripeSubscription({ id: "sub_2", customer: "cus_2", items: { data: [] }, current_period_end: 5 })?.currentPeriodEnd).toBe(5);
    expect(readStripeSubscription({ nope: true })).toBeNull();
  });

  test("form encoding uses Stripe's bracket keys", () => {
    expect(
      encodeStripeForm({
        mode: "subscription",
        line_items: [{ price: "price_1", quantity: 1 }],
        automatic_tax: { enabled: true },
        discounts: null,
        skipped: undefined,
      }),
    ).toBe("mode=subscription&line_items%5B0%5D%5Bprice%5D=price_1&line_items%5B0%5D%5Bquantity%5D=1&automatic_tax%5Benabled%5D=true&discounts=");
  });

  test("live keys only on prod Convex", () => {
    expect(stripeKeyAllowed("sk_test_abc", "https://example-dev-123.convex.cloud", "example-prod-999")).toBe(true);
    expect(stripeKeyAllowed("sk_live_abc", "https://example-dev-123.convex.cloud", "example-prod-999")).toBe(false);
    expect(stripeKeyAllowed("rk_live_abc", "https://example-prod-999.convex.cloud", "example-prod-999")).toBe(true);
    expect(stripeKeyAllowed("rk_live_abc", "https://example-prod-999.convex.cloud", undefined)).toBe(false);
    expect(stripeKeyAllowed("pk_live_abc", "https://example-prod-999.convex.cloud", "example-prod-999")).toBe(false);
  });
});

describe("webhook signatures", () => {
  const body = JSON.stringify({ id: "evt_1" });

  test("accepts a fresh signature, including among several", async () => {
    const now = 1_800_000_000;
    const signature = await stripeSignature(WEBHOOK_SECRET, now, body);
    expect(await verifyStripeSignature(body, `t=${now},v1=${signature}`, WEBHOOK_SECRET, now)).toBe(true);
    expect(await verifyStripeSignature(body, `t=${now},v1=deadbeef,v1=${signature}`, WEBHOOK_SECRET, now + 10)).toBe(true);
  });

  test("refuses forged, tampered, and replayed requests", async () => {
    const now = 1_800_000_000;
    const forged = await stripeSignature("whsec_someone_else", now, body);
    expect(await verifyStripeSignature(body, `t=${now},v1=${forged}`, WEBHOOK_SECRET, now)).toBe(false);
    const real = await stripeSignature(WEBHOOK_SECRET, now, body);
    expect(await verifyStripeSignature(`${body} `, `t=${now},v1=${real}`, WEBHOOK_SECRET, now)).toBe(false);
    expect(await verifyStripeSignature(body, `t=${now},v1=${real}`, WEBHOOK_SECRET, now + 301)).toBe(false);
    expect(await verifyStripeSignature(body, null, WEBHOOK_SECRET, now)).toBe(false);
    expect(await verifyStripeSignature(body, `v1=${real}`, WEBHOOK_SECRET, now)).toBe(false);
  });
});

/* ---------------------------------- convex ---------------------------------- */

type StripeCall = { method: string; path: string; body: URLSearchParams };

/** A fake Stripe API: records calls and answers from `routes`. */
function fakeStripe(routes: (call: StripeCall) => { status?: number; json: unknown } | undefined) {
  const calls: StripeCall[] = [];
  const fetchMock = vi.fn(async (input: string | URL, init?: RequestInit) => {
    const url = new URL(String(input));
    const method = init?.method ?? "GET";
    const body = new URLSearchParams(method === "POST" ? String(init?.body ?? "") : url.search.slice(1));
    const call = { method, path: url.pathname.replace(/^\/v1/, ""), body };
    calls.push(call);
    const answer = routes(call) ?? { status: 404, json: { error: { code: "resource_missing", message: "No such thing" } } };
    return new Response(JSON.stringify(answer.json), { status: answer.status ?? 200, headers: { "content-type": "application/json" } });
  });
  vi.stubGlobal("fetch", fetchMock);
  return { calls, fetchMock };
}

function setup() {
  process.env.ITAM_SIGNUP_ENABLED = "true";
  process.env.ITAM_PLATFORM_ADMIN_EMAIL = OPERATOR;
  process.env.SITE_URL = "http://127.0.0.1:43123";
  process.env.STRIPE_SECRET_KEY = "sk_test_fake";
  process.env.STRIPE_WEBHOOK_SECRET = WEBHOOK_SECRET;
  delete process.env.ITAM_LOCAL_DEV_BYPASS;
  return convexTest(schema, modules);
}

type T = ReturnType<typeof setup>;

beforeEach(() => {
  vi.unstubAllGlobals();
});
afterEach(() => {
  vi.unstubAllGlobals();
  delete process.env.STRIPE_SECRET_KEY;
  delete process.env.STRIPE_WEBHOOK_SECRET;
});

async function readyOperator(t: T) {
  await t.mutation(api.platform.bootstrap, { email: OPERATOR, displayName: "Jonathen", bootstrapCode: "test-bootstrap-code-0123456789" });
  const operator = t.withIdentity({ subject: "op-1", email: OPERATOR, name: "Jonathen", sessionId: "sess-op-1" });
  await operator.mutation(api.platform.linkSession, {});
  const started = await operator.mutation(api.platform.beginTotpEnrollment, {});
  await operator.mutation(api.platform.confirmTotp, { code: await totpCode(started.secret, Date.now()) });
  return operator;
}

async function company(t: T, slug = "acme", billing: Record<string, unknown> | null = { plan: "starter", status: "trialing", trialEndsAt: Date.now() + 10 * DAY }) {
  await t.mutation(internal.tenants.provision, {
    name: "Acme",
    slug,
    ssoAddonEnabled: false,
    ownerPassword: "owner-password-123",
    primaryContactName: "Ada Owner",
    primaryContactEmail: `ada@${slug}.example`,
  });
  const tenant = (await t.run(async (ctx) => ctx.db.query("tenants").withIndex("by_slug", (q) => q.eq("slug", slug)).unique()))!;
  const owner = (await t.run(async (ctx) => ctx.db.get(tenant.ownerUserId!)))!;
  if (billing) {
    await t.run(async (ctx) => {
      const now = Date.now();
      await ctx.db.insert("companyBilling", {
        tenantId: tenant._id,
        plan: "starter",
        interval: "month",
        addons: [],
        status: "active",
        createdAt: now,
        updatedAt: now,
        ...billing,
      } as never);
    });
  }
  return { tenant, admin: t.withIdentity({ subject: owner.betterAuthUserId }) };
}

async function billingRow(t: T, tenantId: Id<"tenants">) {
  return (await t.run(async (ctx) => ctx.db.query("companyBilling").withIndex("by_tenant", (q) => q.eq("tenantId", tenantId)).unique()))!;
}

async function audits(t: T, action: string) {
  return await t.run(async (ctx) => ctx.db.query("auditEvents").withIndex("by_action", (q) => q.eq("action", action)).collect());
}

function subscription(fields: { id?: string; customer?: string; status?: string; keys?: string[]; cancel?: boolean; trialEnd?: number | null } = {}) {
  return {
    id: fields.id ?? "sub_1",
    object: "subscription",
    customer: fields.customer ?? "cus_1",
    status: fields.status ?? "active",
    cancel_at_period_end: fields.cancel ?? false,
    trial_end: fields.trialEnd ?? null,
    items: {
      data: (fields.keys ?? ["nidus_plan_team_month", "nidus_addon_entra_month"]).map((key, index) => ({
        id: `si_${index}`,
        price: { id: `price_${key}`, lookup_key: key },
        current_period_end: Math.floor((Date.now() + 30 * DAY) / 1000),
      })),
    },
  };
}

const PRICES = (call: StripeCall) => {
  if (call.method === "GET" && call.path === "/prices") {
    const keys = [...call.body.entries()].filter(([key]) => key.startsWith("lookup_keys")).map(([, value]) => value);
    return { json: { data: keys.map((key) => ({ id: `price_${key}`, lookup_key: key, active: true })) } };
  }
  return undefined;
};

async function signed(payload: unknown, secret = WEBHOOK_SECRET, at = Math.floor(Date.now() / 1000)) {
  const text = JSON.stringify(payload);
  return { payload: text, signature: `t=${at},v1=${await stripeSignature(secret, at, text)}` };
}

describe("checkout", () => {
  test("creates the customer and a Managed Payments Checkout Session with the trial", async () => {
    const t = setup();
    const { tenant, admin } = await company(t, "acme", { plan: "starter", status: "trialing", trialEndsAt: Date.now() + 10 * DAY });
    const stripe = fakeStripe((call) => {
      if (call.method === "POST" && call.path === "/customers") return { json: { id: "cus_new" } };
      if (call.method === "POST" && call.path === "/coupons") return { json: { id: "nidus_nonprofit_40" } };
      if (call.method === "POST" && call.path === "/checkout/sessions") return { json: { url: "https://checkout.stripe.com/c/pay/cs_test_1" } };
      return PRICES(call);
    });

    const result = await admin.action(api.stripe.choosePlan, { plan: "team", interval: "year", addons: ["entra"] });
    expect(result).toEqual({ kind: "checkout", url: "https://checkout.stripe.com/c/pay/cs_test_1" });
    expect((await billingRow(t, tenant._id)).stripeCustomerId).toBe("cus_new");

    const customer = stripe.calls.find((call) => call.path === "/customers")!;
    // Tax exemption is off under Managed Payments; Nidus never sends tax_exempt.
    expect(customer.body.get("tax_exempt")).toBeNull();
    expect(customer.body.get("metadata[tenantId]")).toBe(tenant._id);
    const session = stripe.calls.find((call) => call.path === "/checkout/sessions")!.body;
    expect(session.get("mode")).toBe("subscription");
    expect(session.get("customer")).toBe("cus_new");
    expect(session.get("line_items[0][price]")).toBe("price_nidus_plan_team_year");
    expect(session.get("line_items[0][quantity]")).toBe("1");
    // The overage price is metered: no quantity.
    expect(session.get("line_items[1][price]")).toBe("price_nidus_overage_team_year");
    expect(session.get("line_items[1][quantity]")).toBeNull();
    expect(session.get("line_items[2][price]")).toBe("price_nidus_addon_entra_year");
    // Managed Payments: Stripe is the merchant of record and owns tax and the customer's address.
    expect(session.get("managed_payments[enabled]")).toBe("true");
    expect(session.get("automatic_tax[enabled]")).toBeNull();
    expect(session.get("tax_id_collection[enabled]")).toBeNull();
    expect(session.get("customer_update[address]")).toBeNull();
    // Nonprofit pricing is off, so no coupon is sent.
    expect(session.get("discounts[0][coupon]")).toBeNull();
    expect(stripe.calls.some((call) => call.path === "/coupons")).toBe(false);
    expect(session.get("subscription_data[trial_end]")).toMatch(/^\d+$/);
    expect(session.get("success_url")).toMatch(/\/admin\/billing\?checkout=success$/);
  });

  test("with a live subscription, a plan change swaps prices in place", async () => {
    const t = setup();
    const { tenant, admin } = await company(t, "acme", {
      plan: "team",
      status: "active",
      addons: ["entra"],
      stripeCustomerId: "cus_1",
      stripeSubscriptionId: "sub_1",
      stripeStatus: "active",
    });
    const stripe = fakeStripe((call) => {
      if (call.method === "GET" && call.path === "/subscriptions/sub_1") return { json: subscription() };
      if (call.method === "POST" && call.path === "/subscriptions/sub_1") {
        return { json: subscription({ keys: ["nidus_plan_business_month"] }) };
      }
      return PRICES(call);
    });
    expect(await admin.action(api.stripe.choosePlan, { plan: "business", interval: "month", addons: ["entra"] })).toEqual({ kind: "changed" });
    const update = stripe.calls.find((call) => call.method === "POST")!.body;
    expect(update.get("items[0][id]")).toBe("si_0");
    expect(update.get("items[0][price]")).toBe("price_nidus_plan_business_month");
    expect(update.get("items[1][id]")).toBe("si_1");
    expect(update.get("items[1][deleted]")).toBe("true");
    // The plan's metered overage price is added alongside.
    expect(update.get("items[2][price]")).toBe("price_nidus_overage_business_month");
    expect(update.get("proration_behavior")).toBe("create_prorations");
    expect(stripe.calls.some((call) => call.path === "/checkout/sessions")).toBe(false);
    const row = await billingRow(t, tenant._id);
    expect(row).toMatchObject({ plan: "business", addons: [], status: "active" });
  });

  test("legacy companies, Enterprise, Free, and non-admins cannot check out", async () => {
    const t = setup();
    fakeStripe(PRICES);
    const legacy = await company(t, "legacy", null);
    await expect(legacy.admin.action(api.stripe.choosePlan, { plan: "team", interval: "month", addons: [] })).rejects.toThrow(/early access/);
    const enterprise = await company(t, "big", { plan: "enterprise", status: "active" });
    await expect(enterprise.admin.action(api.stripe.choosePlan, { plan: "team", interval: "month", addons: [] })).rejects.toThrow(/contract/);
    await expect(enterprise.admin.action(api.stripe.choosePlan, { plan: "free", interval: "month", addons: [] })).rejects.toThrow(/cancel/);
    await expect(t.action(api.stripe.choosePlan, { plan: "team", interval: "month", addons: [] })).rejects.toThrow();
  });

  test("without a Stripe key the page says so and checkout refuses", async () => {
    const t = setup();
    delete process.env.STRIPE_SECRET_KEY;
    const { admin } = await company(t);
    expect((await admin.query(api.billing.mine, {})).payment.available).toBe(false);
    await expect(admin.action(api.stripe.choosePlan, { plan: "team", interval: "month", addons: [] })).rejects.toThrow(/not set up/);
  });

  test("a live key off prod counts as not set up", async () => {
    const t = setup();
    process.env.STRIPE_SECRET_KEY = "sk_live_fake";
    const { admin } = await company(t);
    expect((await admin.query(api.billing.mine, {})).payment.available).toBe(false);
  });
});

describe("webhook", () => {
  test("checkout completed upgrades the company end to end", async () => {
    const t = setup();
    const { tenant, admin } = await company(t, "acme", { plan: "starter", status: "trialing", trialEndsAt: Date.now() + 5 * DAY, stripeCustomerId: "cus_1" });
    const stripe = fakeStripe((call) => {
      if (call.method === "GET" && call.path === "/subscriptions/sub_1") return { json: subscription() };
      if (call.method === "POST" && call.path.startsWith("/customers/")) return { json: { id: "cus_1" } };
      return undefined;
    });
    const event = await signed({
      id: "evt_checkout",
      type: "checkout.session.completed",
      livemode: false,
      data: { object: { id: "cs_1", mode: "subscription", customer: "cus_1", subscription: "sub_1", client_reference_id: tenant._id } },
    });
    expect(await t.action(internal.stripe.receiveWebhook, event)).toEqual({ status: 200, message: "OK" });
    const row = await billingRow(t, tenant._id);
    expect(row).toMatchObject({ plan: "team", addons: ["entra"], status: "active", stripeSubscriptionId: "sub_1" });
    expect(row.trialEndsAt).toBeUndefined();
    const mine = await admin.query(api.billing.mine, {});
    expect(mine.entitlements.sso).toBe(true);
    expect(mine.payment).toMatchObject({ subscribed: true, canManage: true });
    expect((await t.query(api.companyUsers.signInOptions, { slug: "acme" })).ssoAddonEnabled).toBe(true);
    expect(await audits(t, "billing.subscription_synced")).toHaveLength(1);

    // The same event again is a no-op and does not call Stripe.
    const before = stripe.fetchMock.mock.calls.length;
    expect(await t.action(internal.stripe.receiveWebhook, event)).toEqual({ status: 200, message: "Already handled." });
    expect(stripe.fetchMock.mock.calls.length).toBe(before);
  });

  test("portal cancel and downgrade are reflected from one webhook each", async () => {
    const t = setup();
    const { tenant } = await company(t, "acme", { plan: "team", status: "active", addons: ["entra"], stripeCustomerId: "cus_1", stripeSubscriptionId: "sub_1", stripeStatus: "active" });
    let current = subscription({ keys: ["nidus_plan_starter_month"], cancel: true });
    fakeStripe((call) => (call.method === "GET" && call.path === "/subscriptions/sub_1" ? { json: current } : undefined));
    const updated = (id: string) => signed({ id, type: "customer.subscription.updated", livemode: false, data: { object: { id: "sub_1", customer: "cus_1" } } });
    await t.action(internal.stripe.receiveWebhook, await updated("evt_a"));
    expect(await billingRow(t, tenant._id)).toMatchObject({ plan: "starter", addons: [], status: "active", cancelAtPeriodEnd: true });

    current = subscription({ status: "canceled", keys: ["nidus_plan_starter_month"] });
    await t.action(internal.stripe.receiveWebhook, await signed({ id: "evt_b", type: "customer.subscription.deleted", livemode: false, data: { object: { id: "sub_1", customer: "cus_1" } } }));
    const row = await billingRow(t, tenant._id);
    expect(row).toMatchObject({ status: "canceled", stripeStatus: "canceled" });
    expect(row.cancelAtPeriodEnd).toBeUndefined();
    const ent = await t.run(async (ctx) => (await import("./lib/billing")).companyEntitlements(ctx, (await ctx.db.get(tenant._id))!));
    expect(ent).toMatchObject({ plan: "free", assetCap: 50 });
  });

  test("payment failure marks the company past due and is audited", async () => {
    const t = setup();
    const { tenant, admin } = await company(t, "acme", { plan: "team", status: "active", stripeCustomerId: "cus_1", stripeSubscriptionId: "sub_1", stripeStatus: "active" });
    fakeStripe((call) => (call.path === "/subscriptions/sub_1" ? { json: subscription({ status: "past_due" }) } : undefined));
    await t.action(
      internal.stripe.receiveWebhook,
      await signed({
        id: "evt_fail",
        type: "invoice.payment_failed",
        livemode: false,
        data: { object: { id: "in_1", customer: "cus_1", parent: { subscription_details: { subscription: "sub_1" } } } },
      }),
    );
    expect((await billingRow(t, tenant._id)).status).toBe("past_due");
    expect(await admin.query(api.billing.paymentNotice, {})).toMatchObject({ status: "past_due", canManage: true });
    expect(await audits(t, "billing.payment_failed")).toHaveLength(1);
  });

  test("refunds, disputes and fraud warnings resolve through the charge and are audited", async () => {
    const t = setup();
    const { tenant } = await company(t, "acme", { plan: "team", status: "active", stripeCustomerId: "cus_1" });
    fakeStripe((call) => (call.path === "/charges/ch_1" ? { json: { id: "ch_1", customer: "cus_1", amount: 12900, amount_refunded: 4900 } } : undefined));
    const send = async (id: string, type: string, object: Record<string, unknown>) =>
      t.action(internal.stripe.receiveWebhook, await signed({ id, type, livemode: false, data: { object } }));
    expect((await send("evt_r", "charge.refunded", { id: "ch_1", metadata: { tenantId: "spoofed" } })).status).toBe(200);
    await send("evt_d", "charge.dispute.created", { id: "dp_1", charge: "ch_1" });
    await send("evt_f", "radar.early_fraud_warning.created", { id: "issfr_1", charge: "ch_1" });
    const refunded = await audits(t, "billing.refunded");
    expect(refunded).toHaveLength(1);
    expect(refunded[0]!.tenantId).toBe(tenant._id);
    expect(JSON.parse(refunded[0]!.metadataJson!)).toEqual({ stripeId: "ch_1", amountMinor: 4900 });
    expect(await audits(t, "billing.dispute_opened")).toHaveLength(1);
    expect(await audits(t, "billing.fraud_warning")).toHaveLength(1);
  });

  test("forged, replayed, and wrong-mode events are refused before anything is read", async () => {
    const t = setup();
    await company(t, "acme", { plan: "team", status: "active", stripeCustomerId: "cus_1" });
    const stripe = fakeStripe(() => ({ json: subscription({ keys: ["nidus_plan_business_month"] }) }));
    const object = { data: { object: { id: "sub_1", customer: "cus_1" } }, type: "customer.subscription.updated", livemode: false };
    expect((await t.action(internal.stripe.receiveWebhook, await signed({ id: "evt_1", ...object }, "whsec_attacker"))).status).toBe(400);
    const stale = Math.floor(Date.now() / 1000) - 600;
    expect((await t.action(internal.stripe.receiveWebhook, await signed({ id: "evt_2", ...object }, WEBHOOK_SECRET, stale))).status).toBe(400);
    expect((await t.action(internal.stripe.receiveWebhook, await signed({ id: "evt_3", ...object, livemode: true }))).status).toBe(400);
    expect((await t.action(internal.stripe.receiveWebhook, { payload: "{}", signature: null })).status).toBe(400);
    expect(stripe.fetchMock).not.toHaveBeenCalled();
  });

  test("an old finished subscription never overwrites a newer live one, and customers never move between companies", async () => {
    const t = setup();
    const { tenant } = await company(t, "acme", { plan: "team", status: "active", stripeCustomerId: "cus_1", stripeSubscriptionId: "sub_new", stripeStatus: "active" });
    const other = await company(t, "other", { plan: "starter", status: "active", stripeCustomerId: "cus_2" });
    await t.mutation(internal.stripe.applySubscription, {
      snapshot: { id: "sub_old", customer: "cus_1", status: "canceled", cancelAtPeriodEnd: false, trialEnd: null, currentPeriodEnd: null, lookupKeys: [] },
      tenantHint: null,
    });
    expect(await billingRow(t, tenant._id)).toMatchObject({ status: "active", stripeSubscriptionId: "sub_new" });
    const result = await t.mutation(internal.stripe.applySubscription, {
      snapshot: { id: "sub_x", customer: "cus_9", status: "active", cancelAtPeriodEnd: false, trialEnd: null, currentPeriodEnd: null, lookupKeys: ["nidus_plan_business_month"] },
      tenantHint: other.tenant._id,
    });
    expect(result).toBeNull();
    expect((await billingRow(t, other.tenant._id)).plan).toBe("starter");
  });
});

describe("trials", () => {
  test("a trial with no payment drops to Free on its date, after a reminder; Stripe-run trials are left alone", async () => {
    const t = setup();
    const ending = await company(t, "acme", { plan: "team", status: "trialing", trialEndsAt: Date.now() + 2 * DAY });
    const paid = await company(t, "paid", {
      plan: "team",
      status: "trialing",
      trialEndsAt: Date.now() - DAY,
      stripeCustomerId: "cus_p",
      stripeSubscriptionId: "sub_p",
      stripeStatus: "trialing",
    });
    await t.mutation(internal.stripe.processTrials, {});
    expect((await billingRow(t, ending.tenant._id)).trialReminderSentAt).toBeTypeOf("number");
    expect((await billingRow(t, paid.tenant._id)).status).toBe("trialing");

    await t.run(async (ctx) => {
      const row = (await ctx.db.query("companyBilling").withIndex("by_tenant", (q) => q.eq("tenantId", ending.tenant._id)).unique())!;
      await ctx.db.patch(row._id, { trialEndsAt: Date.now() - 1000 });
    });
    expect(await t.mutation(internal.stripe.processTrials, {})).toEqual({ ended: 1 });
    expect((await billingRow(t, ending.tenant._id)).status).toBe("canceled");
    const mine = await ending.admin.query(api.billing.mine, {});
    expect(mine).toMatchObject({ effectivePlan: "free", assetCap: 50 });
    expect(await audits(t, "billing.trial_ended")).toHaveLength(1);
  });
});

describe("tax exemption", () => {
  test("is off under Managed Payments: new exemptions are refused and Stripe never hears about one", async () => {
    const t = setup();
    const { tenant, admin } = await company(t, "acme", { plan: "team", status: "active", stripeCustomerId: "cus_1", stripeSubscriptionId: "sub_1", stripeStatus: "active" });
    const operator = await readyOperator(t);
    await expect(
      operator.mutation(api.billingTax.setTaxExempt, { slug: "acme", kind: "exempt", certificateNumber: "TX-1234", region: "Texas", expiresAt: null, certificate: null }),
    ).rejects.toThrow(/turned off/);
    await expect(operator.mutation(api.billingTax.certificateUploadUrl, { slug: "acme" })).rejects.toThrow(/turned off/);

    // An exemption recorded earlier is ignored: not shown, not listed, not sent.
    await t.run(async (ctx) => {
      const op = (await ctx.db.query("platformOperators").first())!;
      const row = (await ctx.db.query("companyBilling").first())!;
      await ctx.db.patch(row._id, {
        taxExempt: { kind: "exempt", certificateNumber: "TX-1234", region: "Texas", expiresAt: Date.now() + 20 * DAY, setAt: Date.now(), setByOperatorId: op._id },
      });
    });
    expect((await admin.query(api.billing.mine, {})).taxExempt).toBeNull();
    expect(await operator.query(api.billingTax.expiring, {})).toEqual([]);
    expect((await operator.query(api.billing.operatorView, { slug: "acme" })).taxExemptEnabled).toBe(false);
    const stripe = fakeStripe((call) => (call.method === "POST" ? { json: {} } : undefined));
    await t.action(internal.stripe.reconcile, { tenantId: tenant._id });
    expect(stripe.calls.some((call) => call.path.startsWith("/customers"))).toBe(false);

    // Removing it still works, so support can clean up.
    await operator.mutation(api.billingTax.removeTaxExempt, { slug: "acme" });
    expect((await billingRow(t, tenant._id)).taxExempt).toBeUndefined();
    expect(await audits(t, "platform.tax_exempt_removed")).toHaveLength(1);
  });

  test("nonprofit pricing is off: reconcile sends no coupon and clears one left on a subscription", async () => {
    const t = setup();
    const { tenant } = await company(t, "acme", {
      plan: "team",
      status: "active",
      stripeCustomerId: "cus_1",
      stripeSubscriptionId: "sub_1",
      stripeStatus: "active",
      stripeCouponPercent: 30,
    });
    const stripe = fakeStripe((call) => (call.method === "POST" ? { json: { id: "x" } } : undefined));
    await t.action(internal.stripe.reconcile, { tenantId: tenant._id });
    expect(stripe.calls.some((call) => call.path === "/coupons")).toBe(false);
    expect(stripe.calls.find((call) => call.path === "/subscriptions/sub_1")?.body.get("discounts")).toBe("");
    expect((await billingRow(t, tenant._id)).stripeCouponPercent).toBeUndefined();
  });
});
