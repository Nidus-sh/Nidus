/**
 * Google Play Billing for the Android app, mirroring `appStore.ts`.
 *
 * - Products in Play Console: `plan.<starter|team|business>.<month|year>` (base plans or
 *   subscription product IDs). Add-ons stay on the web (Stripe).
 * - Every purchase carries the company's `obfuscatedExternalAccountId` (`playBilling:purchaseToken`).
 * - Convex never trusts the device payload: it fetches the subscription state from the
 *   Google Play Developer API (subscriptionsv2) over TLS.
 */
import type { BillingInterval, BillingStatus, PlanKey } from "./billing";

export const PLAY_PLANS = ["starter", "team", "business"] as const satisfies readonly PlanKey[];
export type PlayPlan = (typeof PLAY_PLANS)[number];

export type PlaySubscriptionState =
  | "SUBSCRIPTION_STATE_ACTIVE"
  | "SUBSCRIPTION_STATE_IN_GRACE_PERIOD"
  | "SUBSCRIPTION_STATE_ON_HOLD"
  | "SUBSCRIPTION_STATE_PAUSED"
  | "SUBSCRIPTION_STATE_CANCELED"
  | "SUBSCRIPTION_STATE_EXPIRED"
  | "SUBSCRIPTION_STATE_PENDING"
  | "SUBSCRIPTION_STATE_UNSPECIFIED";

export function playProductId(plan: PlayPlan, interval: BillingInterval) {
  return `plan.${plan}.${interval}`;
}

export function playProductPlan(productId: string): { plan: PlayPlan; interval: BillingInterval } | null {
  const normalized = productId.replace(/_/g, ".");
  const parts = normalized.split(".");
  // Accept both `plan.starter.month` and `<package>.plan.starter.month`.
  const planIndex = parts.lastIndexOf("plan");
  if (planIndex === -1) return null;
  const plan = parts[planIndex + 1];
  const interval = parts[planIndex + 2];
  if (parts.length !== planIndex + 3) return null;
  if (!(PLAY_PLANS as readonly string[]).includes(plan ?? "")) return null;
  if (interval !== "month" && interval !== "year") return null;
  return { plan: plan as PlayPlan, interval };
}

export function playSubscriptionIsLive(state: string | null | undefined) {
  return (
    state === "SUBSCRIPTION_STATE_ACTIVE" ||
    state === "SUBSCRIPTION_STATE_IN_GRACE_PERIOD" ||
    state === "SUBSCRIPTION_STATE_ON_HOLD"
  );
}

export function billingStatusFromPlay(state: string | null | undefined): BillingStatus {
  switch (state) {
    case "SUBSCRIPTION_STATE_ACTIVE":
      return "active";
    case "SUBSCRIPTION_STATE_IN_GRACE_PERIOD":
    case "SUBSCRIPTION_STATE_ON_HOLD":
      return "past_due";
    default:
      return "canceled";
  }
}

export type PlaySubscriptionSnapshot = {
  purchaseToken: string;
  productId: string;
  subscriptionState: string;
  accountToken: string | null;
  expiresAt: number | null;
  autoRenew: boolean;
  acknowledged: boolean;
};

/** Parses a Google Play Developer API `subscriptionsv2` response into a normalized snapshot. */
export function readPlaySubscription(
  body: Record<string, unknown> | null,
  purchaseToken: string,
): PlaySubscriptionSnapshot | null {
  if (!body || typeof body !== "object") return null;
  const state = typeof body.subscriptionState === "string" ? body.subscriptionState : null;
  const lineItems = Array.isArray(body.lineItems) ? body.lineItems : [];
  const item = lineItems[0] && typeof lineItems[0] === "object" ? (lineItems[0] as Record<string, unknown>) : null;
  const offerDetails =
    item?.offerDetails && typeof item.offerDetails === "object"
      ? (item.offerDetails as Record<string, unknown>)
      : null;
  const productId =
    (typeof item?.productId === "string" && item.productId) ||
    (typeof offerDetails?.basePlanId === "string" ? offerDetails.basePlanId : null);
  if (!state || !productId) return null;

  const expiryIso = typeof item?.expiryTime === "string" ? item.expiryTime : null;
  const expiresAt = expiryIso ? Date.parse(expiryIso) : null;
  const autoRenewingPlan =
    item?.autoRenewingPlan && typeof item.autoRenewingPlan === "object"
      ? (item.autoRenewingPlan as Record<string, unknown>)
      : null;
  const autoRenew = autoRenewingPlan?.autoRenewEnabled === true;

  const ext =
    body.externalAccountIdentifiers && typeof body.externalAccountIdentifiers === "object"
      ? (body.externalAccountIdentifiers as Record<string, unknown>)
      : null;
  const accountToken =
    typeof ext?.obfuscatedExternalAccountId === "string" && ext.obfuscatedExternalAccountId.length > 0
      ? ext.obfuscatedExternalAccountId.toLowerCase()
      : null;

  const acknowledged = body.acknowledgementState === "ACKNOWLEDGEMENT_STATE_ACKNOWLEDGED";

  return {
    purchaseToken,
    productId,
    subscriptionState: state,
    accountToken,
    expiresAt: expiresAt !== null && Number.isFinite(expiresAt) ? expiresAt : null,
    autoRenew,
    acknowledged,
  };
}

/** Extracts `(purchaseToken, subscriptionId)` from a Google Play Pub/Sub RTDN envelope. */
export function decodePlayNotification(body: string): { purchaseToken: string; subscriptionId: string | null } | null {
  try {
    const outer = JSON.parse(body) as { message?: { data?: unknown } };
    const encoded = outer?.message?.data;
    if (typeof encoded !== "string" || !encoded) return null;
    const raw = atob(encoded);
    const decoded = JSON.parse(raw) as {
      subscriptionNotification?: { purchaseToken?: unknown; subscriptionId?: unknown };
    };
    const sub = decoded.subscriptionNotification;
    if (!sub || typeof sub.purchaseToken !== "string" || sub.purchaseToken.length < 10) return null;
    return {
      purchaseToken: sub.purchaseToken,
      subscriptionId: typeof sub.subscriptionId === "string" ? sub.subscriptionId : null,
    };
  } catch {
    return null;
  }
}
