/**
 * Apple in-app purchase (#100): the plans the iOS and Mac app sells through
 * StoreKit, and how an App Store subscription maps onto `companyBilling`.
 *
 * - One subscription group per app, one product per plan and interval.
 *   Add-ons are not sold in the app; Business already includes them, and
 *   Starter and Team buy them on the web (Stripe).
 * - Product ids start with the app's bundle id, because App Store Connect
 *   product ids are unique across the developer account and the Debug build
 *   (`sh.nidus.app.devbuild`) is a separate app record:
 *   `sh.nidus.app.prod.plan.team.year`.
 * - Prices match the web (`PLANS`), at the nearest App Store price point.
 * - Convex never trusts what the device sends. It reads only the transaction
 *   id from it and fetches the subscription from the App Store Server API.
 */
import type { BillingInterval, BillingStatus, PlanKey } from "./billing";
import { isProdConvexDeployment } from "./stripe";

export const APP_STORE_PLANS = ["starter", "team", "business"] as const satisfies readonly PlanKey[];
export type AppStorePlan = (typeof APP_STORE_PLANS)[number];

export type AppStoreEnvironment = "Production" | "Sandbox";

export function appStoreProductId(bundleId: string, plan: AppStorePlan, interval: BillingInterval) {
  return `${bundleId}.plan.${plan}.${interval}`;
}

/**
 * The products the app sells: four, not six. Team and Business yearly are
 * above Apple's $1,000 price ceiling at web prices, so they are bought on the web.
 */
export const APP_STORE_PRODUCTS = [
  { plan: "starter", interval: "month" },
  { plan: "starter", interval: "year" },
  { plan: "team", interval: "month" },
  { plan: "business", interval: "month" },
] as const satisfies readonly { plan: AppStorePlan; interval: BillingInterval }[];

export function appStoreSells(plan: string, interval: string) {
  return APP_STORE_PRODUCTS.some((product) => product.plan === plan && product.interval === interval);
}

/** Every product the app sells, in display order. */
export function appStoreProductIds(bundleId: string) {
  return APP_STORE_PRODUCTS.map((product) => appStoreProductId(bundleId, product.plan, product.interval));
}

/** The plan a product sells, or null when it is not one of this app's products. */
export function appStoreProductPlan(bundleId: string, productId: string): { plan: AppStorePlan; interval: BillingInterval } | null {
  const prefix = `${bundleId}.plan.`;
  if (!productId.startsWith(prefix)) return null;
  const [plan, interval, extra] = productId.slice(prefix.length).split(".");
  if (extra !== undefined) return null;
  if (!(APP_STORE_PLANS as readonly string[]).includes(plan ?? "")) return null;
  if (interval !== "month" && interval !== "year") return null;
  if (!appStoreSells(plan ?? "", interval)) return null;
  return { plan: plan as AppStorePlan, interval };
}

/** Production on prod Convex only (matching ITAM_PROD_CONVEX_DEPLOYMENT); every other deployment uses the sandbox. */
export function appStoreEnvironmentFor(
  convexCloudUrl: string | null | undefined,
  prodDeployment?: string | null,
): AppStoreEnvironment {
  return isProdConvexDeployment(convexCloudUrl, prodDeployment) ? "Production" : "Sandbox";
}

export function appStoreApiBase(environment: AppStoreEnvironment) {
  return environment === "Production" ? "https://api.storekit.itunes.apple.com" : "https://api.storekit-sandbox.itunes.apple.com";
}

/**
 * App Store Server API `status`: 1 active, 2 expired, 3 billing retry,
 * 4 billing grace period, 5 revoked (refund or Family Sharing removed).
 */
export function billingStatusFromAppStore(status: number): BillingStatus {
  switch (status) {
    case 1:
      return "active";
    case 3:
    case 4:
      return "past_due";
    default:
      return "canceled";
  }
}

/** Still the company's subscription (access or a payment Apple is retrying). */
export function appStoreSubscriptionIsLive(status: number | null | undefined) {
  return status === 1 || status === 3 || status === 4;
}

/**
 * The payload of a JWS from Apple, without checking its signature. Use only
 * on data fetched from the App Store Server API over TLS, or to read an id
 * that is then looked up there.
 */
export function decodeAppleJws(jws: string): Record<string, unknown> | null {
  const parts = jws.split(".");
  if (parts.length !== 3 || !parts[1]) return null;
  try {
    const base64 = parts[1].replace(/-/g, "+").replace(/_/g, "/");
    const padded = base64 + "=".repeat((4 - (base64.length % 4)) % 4);
    const bytes = Uint8Array.from(atob(padded), (char) => char.charCodeAt(0));
    const value = JSON.parse(new TextDecoder().decode(bytes)) as unknown;
    return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

const str = (value: unknown) => (typeof value === "string" && value.length > 0 && value.length <= 200 ? value : null);
const num = (value: unknown) => (typeof value === "number" && Number.isFinite(value) ? value : null);

/** What Convex keeps from one subscription in a `GET /inApps/v1/subscriptions/{id}` answer. */
export type AppStoreSubscriptionSnapshot = {
  originalTransactionId: string;
  transactionId: string;
  productId: string;
  bundleId: string;
  environment: AppStoreEnvironment;
  /** The company token the app set on the purchase (`appAccountToken`), lowercase. */
  appAccountToken: string | null;
  status: number;
  expiresAt: number | null;
  autoRenew: boolean;
  revokedAt: number | null;
};

/**
 * Reads the API's answer for the subscription whose original transaction id
 * is given. Null when the answer does not hold it.
 */
export function readAppStoreStatuses(raw: unknown, originalTransactionId: string): AppStoreSubscriptionSnapshot | null {
  if (!raw || typeof raw !== "object") return null;
  const body = raw as { environment?: unknown; bundleId?: unknown; data?: unknown };
  const environment = body.environment === "Production" || body.environment === "Sandbox" ? body.environment : null;
  if (!environment || !Array.isArray(body.data)) return null;
  for (const group of body.data as Array<{ lastTransactions?: unknown }>) {
    if (!Array.isArray(group?.lastTransactions)) continue;
    for (const entry of group.lastTransactions as Array<Record<string, unknown>>) {
      if (str(entry.originalTransactionId) !== originalTransactionId) continue;
      const transaction = typeof entry.signedTransactionInfo === "string" ? decodeAppleJws(entry.signedTransactionInfo) : null;
      const renewal = typeof entry.signedRenewalInfo === "string" ? decodeAppleJws(entry.signedRenewalInfo) : null;
      const status = num(entry.status);
      const productId = str(transaction?.productId);
      const transactionId = str(transaction?.transactionId);
      const bundleId = str(transaction?.bundleId) ?? str(body.bundleId);
      if (!transaction || status === null || !productId || !transactionId || !bundleId) return null;
      return {
        originalTransactionId,
        transactionId,
        productId,
        bundleId,
        environment,
        appAccountToken: str(transaction.appAccountToken)?.toLowerCase() ?? null,
        status,
        expiresAt: num(transaction.expiresDate),
        autoRenew: renewal ? renewal.autoRenewStatus === 1 : true,
        revokedAt: num(transaction.revocationDate),
      };
    }
  }
  return null;
}

/** The original transaction id inside an App Store Server Notification V2 (`signedPayload`). */
export function appStoreNotificationTransaction(signedPayload: string): { originalTransactionId: string; notificationUUID: string | null; type: string | null } | null {
  const payload = decodeAppleJws(signedPayload);
  const data = payload?.data as Record<string, unknown> | undefined;
  const signed = typeof data?.signedTransactionInfo === "string" ? decodeAppleJws(data.signedTransactionInfo) : null;
  const originalTransactionId = str(signed?.originalTransactionId);
  if (!originalTransactionId) return null;
  return { originalTransactionId, notificationUUID: str(payload?.notificationUUID), type: str(payload?.notificationType) };
}

/** A transaction the device just finished: its original transaction id. */
export function appStoreTransactionIds(jws: string): { transactionId: string; originalTransactionId: string } | null {
  const payload = decodeAppleJws(jws);
  const transactionId = str(payload?.transactionId);
  const originalTransactionId = str(payload?.originalTransactionId);
  return transactionId && originalTransactionId ? { transactionId, originalTransactionId } : null;
}

/** RFC 4122 shape, which StoreKit requires for `appAccountToken`. */
export function isAppAccountToken(value: string) {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(value);
}
