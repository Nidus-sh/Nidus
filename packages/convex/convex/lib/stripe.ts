import { encodeStripeForm, STRIPE_API_VERSION, stripeKeyAllowed, stripeKeyMode, type StripeParams } from "@itam/shared";
import { outboundFetch } from "./outbound";

/**
 * A small Stripe REST client over fetch (#98), so it runs in the default
 * Convex runtime next to the webhook HTTP action.
 *
 * Env (Convex only, never printed or committed):
 * - STRIPE_SECRET_KEY: `sk_test_…` on dev, `sk_live_…` on prod. A live key on
 *   any deployment but prod counts as not configured.
 * - STRIPE_WEBHOOK_SECRET: the endpoint's `whsec_…`.
 *
 * Errors never include the key or Stripe's response body; only Stripe's
 * error code and message, which name the field and not the secret.
 */

const API = "https://api.stripe.com/v1";

export type StripeConfig = { secretKey: string; webhookSecret: string | null; livemode: boolean };

export function stripeConfig(): StripeConfig | null {
  const secretKey = process.env.STRIPE_SECRET_KEY?.trim();
  if (!secretKey || !stripeKeyAllowed(secretKey, process.env.CONVEX_CLOUD_URL, process.env.ITAM_PROD_CONVEX_DEPLOYMENT)) return null;
  const webhookSecret = process.env.STRIPE_WEBHOOK_SECRET?.trim() || null;
  return { secretKey, webhookSecret: webhookSecret?.startsWith("whsec_") ? webhookSecret : null, livemode: stripeKeyMode(secretKey) === "live" };
}

export class StripeError extends Error {
  constructor(
    readonly status: number,
    readonly code: string | null,
    message: string,
  ) {
    super(message);
    this.name = "StripeError";
  }
}

export async function stripeRequest<T = Record<string, unknown>>(
  config: StripeConfig,
  method: "GET" | "POST" | "DELETE",
  path: string,
  params: StripeParams = {},
  options: { idempotencyKey?: string } = {},
): Promise<T> {
  const body = encodeStripeForm(params);
  const url = method === "POST" || !body ? `${API}${path}` : `${API}${path}?${body}`;
  const headers: Record<string, string> = {
    authorization: `Bearer ${config.secretKey}`,
    "stripe-version": STRIPE_API_VERSION,
  };
  if (method === "POST") headers["content-type"] = "application/x-www-form-urlencoded";
  if (options.idempotencyKey) headers["idempotency-key"] = options.idempotencyKey;
  const response = await outboundFetch(url, { method, headers, body: method === "POST" ? body : undefined });
  const json = (await response.json().catch(() => null)) as Record<string, unknown> | null;
  if (!response.ok) {
    const error = (json?.error ?? {}) as { code?: string; message?: string };
    throw new StripeError(response.status, error.code ?? null, error.message ?? `Stripe answered ${response.status}.`);
  }
  return json as T;
}

/**
 * Price ids for lookup keys; throws when one is missing so checkout never
 * sells the wrong thing. Keys in `optional` (the metered overage price) are
 * left out when missing, so checkout keeps working before `syncCatalog` has
 * created them; `reportOverage` adds the item later.
 */
export async function pricesForLookupKeys(config: StripeConfig, lookupKeys: readonly string[], optional: readonly string[] = []) {
  const list = await stripeRequest<{ data: Array<{ id: string; lookup_key: string | null; active: boolean }> }>(config, "GET", "/prices", {
    lookup_keys: [...lookupKeys],
    active: true,
    limit: 100,
  });
  const byKey = new Map(list.data.map((price) => [price.lookup_key, price.id]));
  const out: Array<{ lookupKey: string; priceId: string }> = [];
  for (const key of lookupKeys) {
    const id = byKey.get(key);
    if (!id) {
      if (optional.includes(key)) {
        console.warn(`[stripe] no price for ${key} yet; run stripe:syncCatalog`);
        continue;
      }
      throw new StripeError(404, "price_missing", `No active Stripe price has lookup key ${key}. Run stripe:syncCatalog.`);
    }
    out.push({ lookupKey: key, priceId: id });
  }
  return out;
}
