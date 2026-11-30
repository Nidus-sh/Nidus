import { readPlaySubscription, type PlaySubscriptionSnapshot } from "@itam/shared";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import { googleServiceAccessToken } from "./fcm";
import { loadGlobalTenets } from "./tenets";
import { outboundFetch } from "./outbound";

/**
 * Google Play Developer API v3 client over fetch, mirroring `lib/appStore.ts`.
 *
 * Env (Convex only, never printed or committed):
 * - GOOGLE_PLAY_SERVICE_ACCOUNT_JSON (or GOOGLE_PLAY_CLIENT_EMAIL + GOOGLE_PLAY_PRIVATE_KEY)
 * - GOOGLE_PLAY_PACKAGE_NAME (defaults to `sh.nidus.app`)
 */
export type PlayBillingConfig = {
  packageName: string;
  clientEmail: string;
  privateKeyPem: string;
};

export function playBillingConfig(): PlayBillingConfig | null {
  const packageName = process.env.GOOGLE_PLAY_PACKAGE_NAME?.trim() || "sh.nidus.app";
  const rawJson = process.env.GOOGLE_PLAY_SERVICE_ACCOUNT_JSON?.trim();
  if (rawJson?.startsWith("{")) {
    try {
      const parsed = JSON.parse(rawJson) as { client_email?: unknown; private_key?: unknown };
      const clientEmail = typeof parsed.client_email === "string" ? parsed.client_email.trim() : "";
      const privateKeyPem = typeof parsed.private_key === "string" ? parsed.private_key.replace(/\\n/g, "\n").trim() : "";
      if (clientEmail.includes("@") && privateKeyPem.includes("BEGIN PRIVATE KEY")) {
        return { packageName, clientEmail, privateKeyPem };
      }
    } catch {
      return null;
    }
  }
  const clientEmail = process.env.GOOGLE_PLAY_CLIENT_EMAIL?.trim() ?? "";
  const privateKeyPem = (process.env.GOOGLE_PLAY_PRIVATE_KEY ?? "").replace(/\\n/g, "\n").trim();
  if (!clientEmail.includes("@") || !privateKeyPem.includes("BEGIN PRIVATE KEY")) {
    return null;
  }
  return { packageName, clientEmail, privateKeyPem };
}

export async function playBillingSalesOpen(ctx: QueryCtx | MutationCtx) {
  if (!playBillingConfig()) return false;
  return (await loadGlobalTenets(ctx)).billing.appStoreEnabled;
}

export class PlayBillingError extends Error {
  constructor(readonly status: number, message?: string) {
    super(message ?? `Google Play answered ${status}.`);
    this.name = "PlayBillingError";
  }
}

const SCOPE = "https://www.googleapis.com/auth/androidpublisher";

export async function fetchPlaySubscription(
  config: PlayBillingConfig,
  purchaseToken: string,
): Promise<PlaySubscriptionSnapshot | null> {
  if (purchaseToken.length < 10 || purchaseToken.length > 500) return null;
  const token = await googleServiceAccessToken(
    config.clientEmail,
    config.privateKeyPem,
    SCOPE,
    Math.floor(Date.now() / 1000),
  );
  const url = `https://androidpublisher.googleapis.com/androidpublisher/v3/applications/${encodeURIComponent(config.packageName)}/purchases/subscriptionsv2/tokens/${encodeURIComponent(purchaseToken)}`;
  const response = await outboundFetch(url, { headers: { authorization: `Bearer ${token}` } });
  if (response.status === 404 || response.status === 410) return null;
  const json = (await response.json().catch(() => null)) as Record<string, unknown> | null;
  if (!response.ok) throw new PlayBillingError(response.status);
  return readPlaySubscription(json, purchaseToken);
}

export async function acknowledgePlaySubscription(
  config: PlayBillingConfig,
  subscriptionId: string,
  purchaseToken: string,
): Promise<void> {
  const token = await googleServiceAccessToken(
    config.clientEmail,
    config.privateKeyPem,
    SCOPE,
    Math.floor(Date.now() / 1000),
  );
  const url = `https://androidpublisher.googleapis.com/androidpublisher/v3/applications/${encodeURIComponent(config.packageName)}/purchases/subscriptions/${encodeURIComponent(subscriptionId)}/tokens/${encodeURIComponent(purchaseToken)}:acknowledge`;
  await outboundFetch(url, {
    method: "POST",
    headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
    body: JSON.stringify({}),
  }).catch(() => undefined);
}
