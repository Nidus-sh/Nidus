/**
 * Stripe payments (#98): the pure parts, shared by Convex and the tests.
 *
 * Prices live in Stripe. Each one carries a lookup key built from the
 * catalog (`nidus_plan_starter_month`, `nidus_addon_entra_year`), so the same
 * keys work in test mode (dev) and live mode (prod) without a per-environment
 * map of price ids. `stripe:syncCatalog` creates the products and prices.
 */
import {
  ADDON_KEYS,
  ADDONS,
  addonPriceMinor,
  addonsPurchasable,
  assetOverageMinor,
  BILLING_INTERVALS,
  hasAssetOverage,
  isAddonKey,
  isPlanKey,
  planPriceMinor,
  PLANS,
  type AddonKey,
  type BillingInterval,
  type BillingStatus,
  type PlanKey,
} from "./billing";

/** Pinned so a dashboard upgrade never changes the shape Convex reads. */
export const STRIPE_API_VERSION = "2025-03-31.basil";
/** Webhooks older than this (signature timestamp) are refused as replays. */
export const STRIPE_WEBHOOK_TOLERANCE_SECONDS = 300;
/** Stripe needs a trial end at least 48 hours out; a shorter one starts billing now. */
export const STRIPE_MIN_TRIAL_MS = 48 * 60 * 60 * 1000 + 5 * 60 * 1000;
/** Operators see tax-exempt certificates that expire this soon. */
export const TAX_EXEMPT_WARN_DAYS = 30;

/**
 * Support-only tax exemption is off (2026-11-14). With Managed Payments,
 * Stripe is the seller and setting `tax_exempt` on our Customer is not a
 * documented control, so Nidus neither records new exemptions nor sends
 * them to Stripe. The code stays for when Stripe confirms how it works.
 */
export const TAX_EXEMPT_ENABLED = false;

export const TAX_EXEMPT_KINDS = ["exempt", "reverse"] as const;
export type TaxExemptKind = (typeof TAX_EXEMPT_KINDS)[number];
export const TAX_EXEMPT_LABELS: Record<TaxExemptKind, string> = {
  exempt: "Tax exempt",
  reverse: "Reverse charge (EU)",
};

/** Plans a company can buy online. Free is a cancel; Enterprise is a contract. */
export const CHECKOUT_PLANS = ["starter", "team", "business"] as const satisfies readonly PlanKey[];
export type CheckoutPlan = (typeof CHECKOUT_PLANS)[number];

export function isCheckoutPlan(plan: string): plan is CheckoutPlan {
  return (CHECKOUT_PLANS as readonly string[]).includes(plan);
}

/**
 * A Stripe price we sell: a plan, an add-on, or a plan's per-asset overage
 * (a metered price on the meter below, one per plan and interval).
 */
export type StripeItem = { kind: "plan"; plan: PlanKey } | { kind: "addon"; addon: AddonKey } | { kind: "overage"; plan: PlanKey };

/** The Billing Meter for extra assets. Its value is the period's peak overage; the meter keeps the last value sent. */
export const OVERAGE_METER_EVENT = "nidus_asset_overage";
export const OVERAGE_PRODUCT_ID = "nidus_overage_assets";

export function stripeLookupKey(item: StripeItem, interval: BillingInterval) {
  if (item.kind === "overage") return `nidus_overage_${item.plan}_${interval}`;
  return item.kind === "plan" ? `nidus_plan_${item.plan}_${interval}` : `nidus_addon_${item.addon}_${interval}`;
}

/** The product a price belongs to; ids are ours so a second sync finds them. */
export function stripeProductId(item: StripeItem) {
  if (item.kind === "overage") return OVERAGE_PRODUCT_ID;
  return item.kind === "plan" ? `nidus_plan_${item.plan}` : `nidus_addon_${item.addon}`;
}

export function parseStripeLookupKey(key: string | null | undefined): (StripeItem & { interval: BillingInterval }) | null {
  const match = /^nidus_(plan|addon|overage)_([a-z]+)_(month|year)$/.exec(key ?? "");
  if (!match) return null;
  const [, kind, name, interval] = match as unknown as [string, "plan" | "addon" | "overage", string, BillingInterval];
  if (kind === "plan" && isPlanKey(name)) return { kind, plan: name, interval };
  if (kind === "overage" && isPlanKey(name) && hasAssetOverage(name)) return { kind, plan: name, interval };
  if (kind === "addon" && isAddonKey(name)) return { kind, addon: name, interval };
  return null;
}

/** Every price the catalog sells online, with its amount in cents. Overage prices are metered. */
export function stripeCatalog() {
  const out: Array<{
    item: StripeItem;
    interval: BillingInterval;
    lookupKey: string;
    productId: string;
    name: string;
    unitAmount: number;
    metered: boolean;
  }> = [];
  for (const plan of CHECKOUT_PLANS) {
    for (const interval of BILLING_INTERVALS) {
      const item: StripeItem = { kind: "plan", plan };
      out.push({
        item,
        interval,
        lookupKey: stripeLookupKey(item, interval),
        productId: stripeProductId(item),
        name: `Nidus ${PLANS[plan].label}`,
        unitAmount: planPriceMinor(plan, interval) ?? 0,
        metered: false,
      });
      const overage = assetOverageMinor(plan, interval);
      if (overage !== null) {
        const overageItem: StripeItem = { kind: "overage", plan };
        out.push({
          item: overageItem,
          interval,
          lookupKey: stripeLookupKey(overageItem, interval),
          productId: stripeProductId(overageItem),
          name: "Nidus extra assets",
          unitAmount: overage,
          metered: true,
        });
      }
    }
  }
  for (const addon of ADDON_KEYS) {
    for (const interval of BILLING_INTERVALS) {
      const item: StripeItem = { kind: "addon", addon };
      out.push({
        item,
        interval,
        lookupKey: stripeLookupKey(item, interval),
        productId: stripeProductId(item),
        name: `Nidus ${ADDONS[addon].label} add-on`,
        unitAmount: addonPriceMinor(interval),
        metered: false,
      });
    }
  }
  return out;
}

/** The overage price for a plan, when it has one. */
export function overageLookupKey(plan: PlanKey, interval: BillingInterval) {
  return hasAssetOverage(plan) ? stripeLookupKey({ kind: "overage", plan }, interval) : null;
}

/** Metered prices take no quantity at checkout or on a subscription item. */
export function lookupKeyIsMetered(key: string) {
  return parseStripeLookupKey(key)?.kind === "overage";
}

/**
 * The lookup keys for a checkout or a plan change: the plan, its overage
 * price (metered, billed in arrears), and add-ons below Business.
 */
export function checkoutLookupKeys(plan: CheckoutPlan, interval: BillingInterval, addons: readonly AddonKey[]) {
  const keys = [stripeLookupKey({ kind: "plan", plan }, interval)];
  const overage = overageLookupKey(plan, interval);
  if (overage) keys.push(overage);
  if (addonsPurchasable(plan)) {
    for (const addon of ADDON_KEYS) {
      if (addons.includes(addon)) keys.push(stripeLookupKey({ kind: "addon", addon }, interval));
    }
  }
  return keys;
}

/**
 * Stripe's subscription status in ours. `incomplete` (first payment not yet
 * through) keeps whatever the company had, so it returns null. `paused` (a
 * trial ended with no card) and the dead states drop to Free limits.
 */
export function billingStatusFromStripe(status: string): BillingStatus | null {
  switch (status) {
    case "trialing":
      return "trialing";
    case "active":
      return "active";
    case "past_due":
    case "unpaid":
      return "past_due";
    case "canceled":
    case "incomplete_expired":
    case "paused":
      return "canceled";
    default:
      return null;
  }
}

/** A subscription status that still owns the company's billing (no new checkout). */
export function stripeSubscriptionIsLive(status: string | null | undefined) {
  return status === "trialing" || status === "active" || status === "past_due" || status === "unpaid" || status === "incomplete";
}

/** What Convex reads off a Stripe subscription object. */
export type StripeSubscriptionSnapshot = {
  id: string;
  customer: string;
  status: string;
  cancelAtPeriodEnd: boolean;
  /** Seconds, as Stripe sends them. */
  trialEnd: number | null;
  currentPeriodEnd: number | null;
  lookupKeys: string[];
};

/** Reads the fields we use from a raw subscription (any recent API version). */
export function readStripeSubscription(raw: unknown): StripeSubscriptionSnapshot | null {
  const sub = raw as Record<string, unknown> | null;
  if (!sub || typeof sub !== "object" || typeof sub.id !== "string") return null;
  const customer = typeof sub.customer === "string" ? sub.customer : (sub.customer as { id?: string } | null)?.id;
  if (!customer) return null;
  const items = ((sub.items as { data?: unknown[] } | undefined)?.data ?? []) as Array<Record<string, unknown>>;
  const lookupKeys: string[] = [];
  let itemPeriodEnd: number | null = null;
  for (const item of items) {
    const price = item.price as { lookup_key?: string | null } | undefined;
    if (price?.lookup_key) lookupKeys.push(price.lookup_key);
    // Since 2025-03-31.basil the period lives on each item.
    if (typeof item.current_period_end === "number") {
      itemPeriodEnd = Math.max(itemPeriodEnd ?? 0, item.current_period_end);
    }
  }
  const topPeriodEnd = typeof sub.current_period_end === "number" ? sub.current_period_end : null;
  return {
    id: sub.id,
    customer,
    status: typeof sub.status === "string" ? sub.status : "incomplete",
    cancelAtPeriodEnd: sub.cancel_at_period_end === true,
    trialEnd: typeof sub.trial_end === "number" ? sub.trial_end : null,
    currentPeriodEnd: itemPeriodEnd ?? topPeriodEnd,
    lookupKeys,
  };
}

/** The plan, interval and paid add-ons a subscription's prices add up to. Unknown prices are ignored. */
export function subscriptionItems(lookupKeys: readonly string[]) {
  let plan: PlanKey | null = null;
  let interval: BillingInterval | null = null;
  const addons = new Set<AddonKey>();
  for (const key of lookupKeys) {
    const parsed = parseStripeLookupKey(key);
    if (!parsed || parsed.kind === "overage") continue;
    if (parsed.kind === "plan") {
      plan = parsed.plan;
      interval = parsed.interval;
    } else {
      addons.add(parsed.addon);
      interval ??= parsed.interval;
    }
  }
  return { plan, interval, addons: ADDON_KEYS.filter((addon) => addons.has(addon)) };
}

/**
 * A meter event for a company's overage. `identifier` makes a retry of the
 * same event a no-op on Stripe's side (24-hour dedupe window).
 */
export function overageMeterEvent(customerId: string, value: number, identifier: string, nowMs: number) {
  return {
    event_name: OVERAGE_METER_EVENT,
    identifier,
    timestamp: Math.floor(nowMs / 1000),
    payload: { stripe_customer_id: customerId, value: String(Math.max(0, Math.floor(value))) },
  };
}

/** Coupon id for a nonprofit percentage; one coupon per percentage, applied forever. */
export function nonprofitCouponId(percent: number) {
  return `nidus_nonprofit_${percent}`;
}

/* ------------------------------ form encoding ------------------------------ */

export type StripeParams = { [key: string]: StripeParamValue };
type StripeParamValue = string | number | boolean | null | undefined | StripeParams | StripeParamValue[];

/**
 * Stripe's API takes `application/x-www-form-urlencoded` with bracketed keys
 * (`line_items[0][price]=…`). Undefined values are left out; null sends an
 * empty string, which Stripe reads as "unset".
 */
export function encodeStripeForm(params: StripeParams): string {
  const pairs: string[] = [];
  const walk = (prefix: string, value: StripeParamValue) => {
    if (value === undefined) return;
    if (value === null) {
      pairs.push(`${encodeURIComponent(prefix)}=`);
    } else if (Array.isArray(value)) {
      value.forEach((entry, index) => walk(`${prefix}[${index}]`, entry));
    } else if (typeof value === "object") {
      for (const [key, entry] of Object.entries(value)) walk(prefix ? `${prefix}[${key}]` : key, entry);
    } else {
      pairs.push(`${encodeURIComponent(prefix)}=${encodeURIComponent(String(value))}`);
    }
  };
  walk("", params);
  return pairs.join("&");
}

/* --------------------------- webhook signatures --------------------------- */

const encoder = new TextEncoder();

function hex(bytes: ArrayBuffer) {
  return Array.from(new Uint8Array(bytes), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

function sameText(a: string, b: string) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let index = 0; index < a.length; index += 1) diff |= a.charCodeAt(index) ^ b.charCodeAt(index);
  return diff === 0;
}

export async function stripeSignature(secret: string, timestamp: number, payload: string) {
  const key = await crypto.subtle.importKey("raw", encoder.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return hex(await crypto.subtle.sign("HMAC", key, encoder.encode(`${timestamp}.${payload}`)));
}

/**
 * Checks a `Stripe-Signature` header (`t=…,v1=…[,v1=…]`) against the raw
 * body. Fails when no v1 signature matches or the timestamp is more than the
 * tolerance away from now, so a captured request cannot be replayed later.
 */
export async function verifyStripeSignature(
  payload: string,
  header: string | null,
  secret: string,
  nowSeconds: number,
  toleranceSeconds = STRIPE_WEBHOOK_TOLERANCE_SECONDS,
): Promise<boolean> {
  if (!header || !secret) return false;
  let timestamp: number | null = null;
  const signatures: string[] = [];
  for (const part of header.split(",")) {
    const [key, value] = part.split("=", 2).map((text) => text?.trim() ?? "");
    if (key === "t" && /^\d+$/.test(value ?? "")) timestamp = Number(value);
    if (key === "v1" && value) signatures.push(value);
  }
  if (timestamp === null || signatures.length === 0) return false;
  if (Math.abs(nowSeconds - timestamp) > toleranceSeconds) return false;
  const expected = await stripeSignature(secret, timestamp, payload);
  return signatures.some((signature) => sameText(signature, expected));
}

/* ------------------------------- deployments ------------------------------- */

export function isProdConvexDeployment(
  convexCloudUrl: string | null | undefined,
  prodDeployment: string | null | undefined,
) {
  const slug = prodDeployment?.trim() ?? "";
  if (!slug) return false;
  return (convexCloudUrl ?? "").includes(`//${slug}.`);
}

export function stripeKeyMode(key: string): "live" | "test" | null {
  if (/^(sk|rk)_live_/.test(key)) return "live";
  if (/^(sk|rk)_test_/.test(key)) return "test";
  return null;
}

/** Live keys only on prod Convex (matching ITAM_PROD_CONVEX_DEPLOYMENT); test keys anywhere. */
export function stripeKeyAllowed(
  key: string,
  convexCloudUrl: string | null | undefined,
  prodDeployment?: string | null,
) {
  const mode = stripeKeyMode(key);
  if (mode === null) return false;
  if (mode === "test") return true;
  return isProdConvexDeployment(convexCloudUrl, prodDeployment);
}
