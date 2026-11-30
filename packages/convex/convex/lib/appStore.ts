import {
  appStoreApiBase,
  appStoreEnvironmentFor,
  bytesToBase64Url,
  readAppStoreStatuses,
  type AppStoreEnvironment,
  type AppStoreSubscriptionSnapshot,
} from "@itam/shared";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import { loadGlobalTenets } from "./tenets";
import { outboundFetch } from "./outbound";

/**
 * A small App Store Server API client over fetch (#100), in the default
 * Convex runtime like the Stripe client.
 *
 * Env (Convex only, never printed or committed):
 * - APPSTORE_ISSUER_ID: App Store Connect → Users and Access → Integrations → In-App Purchase, the issuer id.
 * - APPSTORE_KEY_ID and APPSTORE_PRIVATE_KEY: that In-App Purchase key (the .p8 file's PEM).
 * - APPSTORE_BUNDLE_ID: the app this deployment sells through, `sh.nidus.app.prod` on prod and
 *   `sh.nidus.app.devbuild` on dev. Its product ids start with it.
 *
 * Prod Convex asks the Production API first and, when Apple does not know the
 * purchase there, the Sandbox (Apple's advice for review): App Review and
 * TestFlight buy the Release build in the sandbox. Sandbox subscriptions renew
 * every few minutes and stop within hours, so a tester's free plan does not
 * last. Every other deployment uses the Sandbox only, so a production purchase
 * never reaches dev.
 */
export type AppStoreConfig = {
  issuerId: string;
  keyId: string;
  privateKeyPem: string;
  bundleId: string;
  environment: AppStoreEnvironment;
};

export function appStoreConfig(): AppStoreConfig | null {
  const issuerId = process.env.APPSTORE_ISSUER_ID?.trim() ?? "";
  const keyId = process.env.APPSTORE_KEY_ID?.trim() ?? "";
  const privateKeyPem = (process.env.APPSTORE_PRIVATE_KEY ?? "").replace(/\\n/g, "\n").trim();
  const bundleId = process.env.APPSTORE_BUNDLE_ID?.trim() ?? "";
  if (!/^[0-9a-f-]{36}$/i.test(issuerId) || !/^[A-Z0-9]{10}$/.test(keyId) || !privateKeyPem.includes("BEGIN PRIVATE KEY") || !/^[\w.-]+$/.test(bundleId)) {
    return null;
  }
  return { issuerId, keyId, privateKeyPem, bundleId, environment: appStoreEnvironmentFor(process.env.CONVEX_CLOUD_URL) };
}

/**
 * New in-app purchases are open: the env is set and an operator turned on
 * Billing → In-app purchase (`tenets.billing.appStoreEnabled`, off by
 * default). Subscriptions already bought keep syncing either way.
 */
export async function appStoreSalesOpen(ctx: QueryCtx | MutationCtx) {
  if (!appStoreConfig()) return false;
  return (await loadGlobalTenets(ctx)).billing.appStoreEnabled;
}

export class AppStoreError extends Error {
  constructor(
    readonly status: number,
    readonly code: number | null,
  ) {
    super(`App Store answered ${status}${code ? ` (${code})` : ""}.`);
    this.name = "AppStoreError";
  }
}

function pemBytes(pem: string) {
  const body = pem.replace(/-----(BEGIN|END) PRIVATE KEY-----/g, "").replace(/\s+/g, "");
  return Uint8Array.from(atob(body), (char) => char.charCodeAt(0));
}

/** The API's ES256 bearer token, good for five minutes (Apple allows up to 60). */
export async function appStoreApiToken(config: AppStoreConfig, nowSeconds: number) {
  const encode = (value: unknown) => bytesToBase64Url(new TextEncoder().encode(JSON.stringify(value)));
  const header = encode({ alg: "ES256", kid: config.keyId, typ: "JWT" });
  const claims = encode({ iss: config.issuerId, iat: nowSeconds, exp: nowSeconds + 300, aud: "appstoreconnect-v1", bid: config.bundleId });
  const signingInput = `${header}.${claims}`;
  const key = await crypto.subtle.importKey("pkcs8", pemBytes(config.privateKeyPem) as BufferSource, { name: "ECDSA", namedCurve: "P-256" }, false, ["sign"]);
  const signature = new Uint8Array(await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, key, new TextEncoder().encode(signingInput)));
  return `${signingInput}.${bytesToBase64Url(signature)}`;
}

/**
 * The subscription a transaction belongs to, as Apple has it now
 * (`GET /inApps/v1/subscriptions/{transactionId}`). Null when Apple does not
 * know it in this deployment's environment. A verified server notification
 * names its environment, so only that one is asked.
 */
export async function fetchAppStoreSubscription(
  config: AppStoreConfig,
  transactionId: string,
  originalTransactionId: string,
  onlyEnvironment?: AppStoreEnvironment,
): Promise<AppStoreSubscriptionSnapshot | null> {
  if (!/^\d{1,30}$/.test(transactionId) || !/^\d{1,30}$/.test(originalTransactionId)) return null;
  const token = await appStoreApiToken(config, Math.floor(Date.now() / 1000));
  if (onlyEnvironment) {
    if (!appStoreEnvironmentAccepted(config, onlyEnvironment)) return null;
    return await fetchSubscriptionIn(onlyEnvironment, token, transactionId, originalTransactionId);
  }
  const found = await fetchSubscriptionIn(config.environment, token, transactionId, originalTransactionId);
  if (found || config.environment !== "Production") return found;
  return await fetchSubscriptionIn("Sandbox", token, transactionId, originalTransactionId);
}

/**
 * The environments a deployment accepts purchases from: prod takes Production
 * and (for App Review and TestFlight) Sandbox. On prod, `applySubscription`
 * applies a Sandbox purchase only to a company in `appStoreSandboxCompanies`.
 */
export function appStoreEnvironmentAccepted(config: AppStoreConfig, environment: AppStoreEnvironment) {
  return environment === config.environment || (config.environment === "Production" && environment === "Sandbox");
}

/**
 * Company slugs whose Sandbox (free) purchases count on prod: the App Review
 * company, plus any in `APPSTORE_SANDBOX_COMPANIES` (comma-separated, for
 * TestFlight testers).
 */
export function appStoreSandboxCompanies() {
  const extra = (process.env.APPSTORE_SANDBOX_COMPANIES ?? "")
    .split(",")
    .map((slug) => slug.trim().toLowerCase())
    .filter(Boolean);
  return new Set(["appreview", ...extra]);
}

async function fetchSubscriptionIn(
  environment: AppStoreEnvironment,
  token: string,
  transactionId: string,
  originalTransactionId: string,
): Promise<AppStoreSubscriptionSnapshot | null> {
  const response = await outboundFetch(`${appStoreApiBase(environment)}/inApps/v1/subscriptions/${transactionId}`, {
    headers: { authorization: `Bearer ${token}` },
  });
  const json = (await response.json().catch(() => null)) as Record<string, unknown> | null;
  if (response.status === 404) return null;
  if (!response.ok) throw new AppStoreError(response.status, typeof json?.errorCode === "number" ? json.errorCode : null);
  return readAppStoreStatuses(json, originalTransactionId);
}
