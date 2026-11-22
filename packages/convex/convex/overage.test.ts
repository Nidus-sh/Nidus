/// <reference types="vite/client" />
import {
  assetOverageMinor,
  cheaperPlanAt,
  lookupKeyIsMetered,
  monthlyCostAt,
  nextOverageTrack,
  overageAssets,
  overageBilled,
  parseStripeLookupKey,
  priceQuote,
  stripeCatalog,
  subscriptionItems,
} from "@itam/shared";
import { convexTest } from "convex-test";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { api, internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import schema from "./schema";

const modules = import.meta.glob(["./**/*.ts", "!./**/*.test.ts", "!./auth.ts", "!./auth.config.ts", "!./convex.config.ts", "!./http.ts", "!./entra.ts"]);

const DAY = 24 * 60 * 60 * 1000;

/* ---------------------------------- shared ---------------------------------- */

describe("overage pricing", () => {
  test("per plan, yearly is ten months, Free and Enterprise have none", () => {
    expect(assetOverageMinor("starter", "month")).toBe(25);
    expect(assetOverageMinor("team", "month")).toBe(15);
    expect(assetOverageMinor("business", "month")).toBe(10);
    expect(assetOverageMinor("starter", "year")).toBe(250);
    expect(assetOverageMinor("free", "month")).toBeNull();
    expect(assetOverageMinor("enterprise", "month")).toBeNull();
    expect(overageAssets(260, 250)).toBe(10);
    expect(overageAssets(200, 250)).toBe(0);
    expect(overageAssets(5000, null)).toBe(0);
  });

  test("billed only for a live Stripe subscription, not trials, App Store, or a bigger grant", () => {
    const base = { stripeLive: true, appleLive: false, status: "active" as const, paidPlan: "starter" as const, effectivePlan: "starter" as const };
    expect(overageBilled(base)).toBe(true);
    expect(overageBilled({ ...base, status: "past_due" })).toBe(true);
    expect(overageBilled({ ...base, status: "trialing" })).toBe(false);
    expect(overageBilled({ ...base, stripeLive: false })).toBe(false);
    expect(overageBilled({ ...base, appleLive: true })).toBe(false);
    expect(overageBilled({ ...base, effectivePlan: "business" })).toBe(false);
    expect(overageBilled({ ...base, paidPlan: "free", effectivePlan: "free" })).toBe(false);
  });

  test("the quote adds the period's extra assets as a line", () => {
    const state = { plan: "starter" as const, interval: "month" as const, addons: [], status: "active" as const };
    const quote = priceQuote(state, [], { now: Date.now(), overageAssets: 40 });
    expect(quote.lines.at(-1)).toMatchObject({ key: "overage", chargedMinor: 1000, label: "40 extra assets × $0.25" });
    expect(quote.totalMinor).toBe(4900 + 1000);
    expect(priceQuote(state, [], { now: Date.now() }).lines.some((line) => line.key === "overage")).toBe(false);
  });

  test("suggests a bigger plan once it costs less", () => {
    expect(monthlyCostAt("starter", 300)).toBe(4900 + 50 * 25);
    // Starter at 570 assets: $49 + 320 × $0.25 = $129, the same as Team.
    expect(cheaperPlanAt("starter", 560)).toBeNull();
    expect(cheaperPlanAt("starter", 600)).toBe("team");
    expect(cheaperPlanAt("team", 1200)).toBeNull();
    expect(cheaperPlanAt("team", 3000)).toBe("business");
    expect(cheaperPlanAt("business", 10000)).toBeNull();
  });

  test("the peak only grows within a period and restarts with a new period or plan", () => {
    const empty = { periodEnd: null, plan: null, peak: 0, reported: null };
    const first = nextOverageTrack(empty, { periodEnd: 1000, plan: "starter", overage: 12, billed: true });
    expect(first).toMatchObject({ desired: 12, send: true, track: { peak: 12, reported: null } });
    const sent = { ...first.track, reported: 12 };
    // Archiving assets does not lower the bill for the period.
    expect(nextOverageTrack(sent, { periodEnd: 1000, plan: "starter", overage: 3, billed: true })).toMatchObject({ desired: 12, send: false });
    expect(nextOverageTrack(sent, { periodEnd: 1000, plan: "starter", overage: 20, billed: true })).toMatchObject({ desired: 20, send: true });
    // A new period starts from the current overage.
    expect(nextOverageTrack(sent, { periodEnd: 2000, plan: "starter", overage: 3, billed: true })).toMatchObject({ desired: 3, send: true, track: { peak: 3, reported: null } });
    // A plan change starts again under the new allotment.
    expect(nextOverageTrack(sent, { periodEnd: 1000, plan: "team", overage: 0, billed: true })).toMatchObject({ desired: 0, send: false });
    // No longer billed (a grant): the meter goes back to 0.
    expect(nextOverageTrack(sent, { periodEnd: 1000, plan: "starter", overage: 12, billed: false })).toMatchObject({ desired: 0, send: true });
    // Never over, nothing sent.
    expect(nextOverageTrack(empty, { periodEnd: 1000, plan: "team", overage: 0, billed: true }).send).toBe(false);
  });

  test("Stripe catalog: metered overage prices with their own lookup keys", () => {
    const overage = stripeCatalog().filter((entry) => entry.metered);
    expect(overage.map((entry) => entry.lookupKey).sort()).toEqual([
      "nidus_overage_business_month",
      "nidus_overage_business_year",
      "nidus_overage_starter_month",
      "nidus_overage_starter_year",
      "nidus_overage_team_month",
      "nidus_overage_team_year",
    ]);
    expect(overage.find((entry) => entry.lookupKey === "nidus_overage_team_year")?.unitAmount).toBe(150);
    expect(new Set(overage.map((entry) => entry.productId))).toEqual(new Set(["nidus_overage_assets"]));
    expect(parseStripeLookupKey("nidus_overage_team_month")).toEqual({ kind: "overage", plan: "team", interval: "month" });
    expect(parseStripeLookupKey("nidus_overage_free_month")).toBeNull();
    expect(lookupKeyIsMetered("nidus_overage_team_month")).toBe(true);
    expect(lookupKeyIsMetered("nidus_plan_team_month")).toBe(false);
    // The overage item never changes the plan or add-ons read off a subscription.
    expect(subscriptionItems(["nidus_overage_business_month", "nidus_plan_team_month"])).toEqual({ plan: "team", interval: "month", addons: [] });
  });
});

/* ---------------------------------- convex ---------------------------------- */

type StripeCall = { method: string; path: string; body: URLSearchParams };

function fakeStripe(routes: (call: StripeCall) => { status?: number; json: unknown } | undefined) {
  const calls: StripeCall[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: string | URL, init?: RequestInit) => {
      const url = new URL(String(input));
      const method = init?.method ?? "GET";
      const body = new URLSearchParams(method === "POST" ? String(init?.body ?? "") : url.search.slice(1));
      const call = { method, path: url.pathname.replace(/^\/v1/, ""), body };
      calls.push(call);
      const answer = routes(call) ?? { status: 404, json: { error: { code: "resource_missing", message: "No such thing" } } };
      return new Response(JSON.stringify(answer.json), { status: answer.status ?? 200, headers: { "content-type": "application/json" } });
    }),
  );
  return calls;
}

const PRICES = (call: StripeCall) => {
  if (call.method === "GET" && call.path === "/prices") {
    const keys = [...call.body.entries()].filter(([key]) => key.startsWith("lookup_keys")).map(([, value]) => value);
    return { json: { data: keys.map((key) => ({ id: `price_${key}`, lookup_key: key, active: true })) } };
  }
  return undefined;
};

function setup() {
  process.env.SITE_URL = "http://127.0.0.1:43123";
  process.env.STRIPE_SECRET_KEY = "sk_test_fake";
  delete process.env.ITAM_LOCAL_DEV_BYPASS;
  return convexTest(schema, modules);
}

type T = ReturnType<typeof setup>;

beforeEach(() => vi.unstubAllGlobals());
afterEach(() => {
  vi.unstubAllGlobals();
  delete process.env.STRIPE_SECRET_KEY;
});

const PERIOD_END = Date.now() + 20 * DAY;

/** A Starter company (250 assets) on a live Stripe subscription, unless `billing` says otherwise. */
async function company(t: T, billing: Record<string, unknown> = {}) {
  await t.mutation(internal.tenants.provision, {
    name: "Acme",
    slug: "acme",
    ssoAddonEnabled: false,
    ownerPassword: "owner-password-123",
    primaryContactName: "Ada Owner",
    primaryContactEmail: "ada@acme.example",
  });
  const tenant = (await t.run(async (ctx) => ctx.db.query("tenants").withIndex("by_slug", (q) => q.eq("slug", "acme")).unique()))!;
  const owner = (await t.run(async (ctx) => ctx.db.get(tenant.ownerUserId!)))!;
  await t.run(async (ctx) => {
    const existing = await ctx.db.query("companyBilling").withIndex("by_tenant", (q) => q.eq("tenantId", tenant._id)).unique();
    if (existing) await ctx.db.delete(existing._id);
    const now = Date.now();
    await ctx.db.insert("companyBilling", {
      tenantId: tenant._id,
      plan: "starter",
      interval: "month",
      addons: [],
      status: "active",
      currentPeriodEnd: PERIOD_END,
      stripeCustomerId: "cus_1",
      stripeSubscriptionId: "sub_1",
      stripeStatus: "active",
      createdAt: now,
      updatedAt: now,
      ...billing,
    } as never);
  });
  return { tenant, admin: t.withIdentity({ subject: owner.betterAuthUserId }) };
}

async function row(t: T, tenantId: Id<"tenants">) {
  return (await t.run(async (ctx) => ctx.db.query("companyBilling").withIndex("by_tenant", (q) => q.eq("tenantId", tenantId)).unique()))!;
}

async function scheduledReports(t: T) {
  const all = await t.run(async (ctx) => ctx.db.system.query("_scheduled_functions").collect());
  return all.filter((job) => job.name.includes("reportOverage")).map((job) => job.args[0] as { value: number; seq: number });
}

describe("usage reporting", () => {
  test("a recount over the allotment records the peak and schedules a meter report", async () => {
    const t = setup();
    const { tenant, admin } = await company(t);
    await t.mutation(internal.billing.storeUsage, { tenantId: tenant._id, assetCount: 290 });
    expect(await row(t, tenant._id)).toMatchObject({ overagePeak: 40, overagePeriodEnd: PERIOD_END, overagePlan: "starter", overageSeq: 1 });
    expect(await scheduledReports(t)).toEqual([expect.objectContaining({ value: 40, seq: 1 })]);

    // Fewer assets later in the period: the peak stays, nothing new to send once Stripe holds it.
    await t.run(async (ctx) => {
      const billing = await ctx.db.query("companyBilling").withIndex("by_tenant", (q) => q.eq("tenantId", tenant._id)).unique();
      await ctx.db.patch(billing!._id, { overageReported: 40 });
    });
    await t.mutation(internal.billing.storeUsage, { tenantId: tenant._id, assetCount: 260 });
    expect((await row(t, tenant._id)).overagePeak).toBe(40);
    expect(await scheduledReports(t)).toHaveLength(1);

    const mine = await admin.query(api.billing.mine, {});
    expect(mine.overage).toMatchObject({ billed: true, reason: null, perAssetMinor: 25, current: 10, peak: 40, estimateMinor: 1000 });
    expect(mine.quote?.totalMinor).toBe(4900 + 1000);
    const notice = await admin.query(api.billing.capNotice, {});
    expect(notice?.overage).toEqual({ perAssetMinor: 25, interval: "month", extra: 10 });
  });

  test("trials, App Store payers, Free, and companies without a subscription are never metered", async () => {
    for (const billing of [
      { status: "trialing", trialEndsAt: Date.now() + 5 * DAY },
      { stripeSubscriptionId: undefined, stripeStatus: undefined, stripeCustomerId: undefined, appleOriginalTransactionId: "1000", appleStatus: 1 },
      { plan: "free" },
      { stripeSubscriptionId: undefined, stripeStatus: undefined },
    ]) {
      const t = setup();
      const { tenant, admin } = await company(t, billing);
      await t.mutation(internal.billing.storeUsage, { tenantId: tenant._id, assetCount: 400 });
      expect(await scheduledReports(t)).toEqual([]);
      const mine = await admin.query(api.billing.mine, {});
      expect(mine.quote?.lines.some((line) => line.key === "overage")).toBe(false);
      if (billing.plan === "free") expect(mine.overage).toBeNull();
      else expect(mine.overage?.billed).toBe(false);
    }
  });

  test("App Store payers are told why, and keep the soft cap banner", async () => {
    const t = setup();
    const { tenant, admin } = await company(t, {
      stripeSubscriptionId: undefined,
      stripeStatus: undefined,
      stripeCustomerId: undefined,
      appleOriginalTransactionId: "1000",
      appleStatus: 1,
    });
    await t.mutation(internal.billing.storeUsage, { tenantId: tenant._id, assetCount: 300 });
    expect((await admin.query(api.billing.mine, {})).overage?.reason).toBe("apple");
    const notice = await admin.query(api.billing.capNotice, {});
    expect(notice?.level).toBe("over");
    expect(notice?.overage).toBeNull();
  });

  test("reportOverage adds the metered item to an older subscription, then sends the peak", async () => {
    const t = setup();
    const { tenant } = await company(t, { overageSeq: 3 });
    const calls = fakeStripe((call) => {
      if (call.method === "GET" && call.path === "/subscriptions/sub_1") {
        return { json: { id: "sub_1", items: { data: [{ id: "si_0", price: { lookup_key: "nidus_plan_starter_month" } }] } } };
      }
      if (call.method === "POST" && call.path === "/subscription_items") return { json: { id: "si_1" } };
      if (call.method === "POST" && call.path === "/billing/meter_events") return { json: { identifier: "x" } };
      return PRICES(call);
    });
    await t.action(internal.stripe.reportOverage, { tenantId: tenant._id, value: 40, seq: 3 });
    const item = calls.find((call) => call.path === "/subscription_items")!.body;
    expect(item.get("subscription")).toBe("sub_1");
    expect(item.get("price")).toBe("price_nidus_overage_starter_month");
    expect(item.get("quantity")).toBeNull();
    const meter = calls.find((call) => call.path === "/billing/meter_events")!.body;
    expect(meter.get("event_name")).toBe("nidus_asset_overage");
    expect(meter.get("payload[stripe_customer_id]")).toBe("cus_1");
    expect(meter.get("payload[value]")).toBe("40");
    expect(meter.get("identifier")).toBe(`nidus-overage-${tenant._id}-3`);
    expect(await row(t, tenant._id)).toMatchObject({ stripeOverageItem: true, overageReported: 40 });

    // A superseded report (an older seq) does nothing.
    const before = calls.length;
    await t.action(internal.stripe.reportOverage, { tenantId: tenant._id, value: 10, seq: 2 });
    expect(calls.length).toBe(before);
  });

  test("a Stripe failure is logged and left for the next recount", async () => {
    const t = setup();
    const { tenant } = await company(t, { overageSeq: 1, stripeOverageItem: true });
    vi.spyOn(console, "error").mockImplementation(() => {});
    fakeStripe(() => ({ status: 500, json: { error: { code: "api_error", message: "down" } } }));
    await t.action(internal.stripe.reportOverage, { tenantId: tenant._id, value: 5, seq: 1 });
    expect((await row(t, tenant._id)).overageReported).toBeUndefined();
    // Still behind, so the next recount schedules another report.
    await t.mutation(internal.billing.storeUsage, { tenantId: tenant._id, assetCount: 255 });
    expect(await scheduledReports(t)).toEqual([expect.objectContaining({ value: 5, seq: 2 })]);
  });

  test("checkout still works before syncCatalog has created the overage prices", async () => {
    const t = setup();
    const { admin } = await company(t, { status: "trialing", trialEndsAt: Date.now() + 10 * DAY, stripeSubscriptionId: undefined, stripeStatus: undefined });
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const calls = fakeStripe((call) => {
      if (call.method === "GET" && call.path === "/prices") {
        const keys = [...call.body.entries()].filter(([key]) => key.startsWith("lookup_keys")).map(([, value]) => value);
        return { json: { data: keys.filter((key) => !key.startsWith("nidus_overage_")).map((key) => ({ id: `price_${key}`, lookup_key: key, active: true })) } };
      }
      if (call.method === "POST" && call.path === "/checkout/sessions") return { json: { url: "https://checkout.stripe.com/c/pay/cs_1" } };
      return undefined;
    });
    expect(await admin.action(api.stripe.choosePlan, { plan: "team", interval: "month", addons: [] })).toMatchObject({ kind: "checkout" });
    const session = calls.find((call) => call.path === "/checkout/sessions")!.body;
    expect(session.get("line_items[0][price]")).toBe("price_nidus_plan_team_month");
    expect(session.get("line_items[1][price]")).toBeNull();
  });

  test("syncCatalog creates the meter and metered prices on it", async () => {
    const t = setup();
    const calls = fakeStripe((call) => {
      if (call.method === "GET" && call.path === "/billing/meters") return { json: { data: [] } };
      if (call.method === "POST" && call.path === "/billing/meters") return { json: { id: "mtr_1" } };
      if (call.method === "GET" && call.path === "/prices") return { json: { data: [] } };
      if (call.method === "GET" && call.path.startsWith("/products/")) return { json: { id: "ok" } };
      if (call.method === "POST" && call.path === "/prices") return { json: { id: "price_new" } };
      return undefined;
    });
    await t.action(internal.stripe.syncCatalog, {});
    const meter = calls.find((call) => call.method === "POST" && call.path === "/billing/meters")!.body;
    expect(meter.get("default_aggregation[formula]")).toBe("last");
    expect(meter.get("customer_mapping[event_payload_key]")).toBe("stripe_customer_id");
    const prices = calls.filter((call) => call.method === "POST" && call.path === "/prices").map((call) => call.body);
    expect(prices).toHaveLength(18);
    const team = prices.find((body) => body.get("lookup_key") === "nidus_overage_team_month")!;
    expect(team.get("recurring[usage_type]")).toBe("metered");
    expect(team.get("recurring[meter]")).toBe("mtr_1");
    expect(team.get("unit_amount")).toBe("15");
    const plan = prices.find((body) => body.get("lookup_key") === "nidus_plan_team_month")!;
    expect(plan.get("recurring[usage_type]")).toBeNull();
  });
});
