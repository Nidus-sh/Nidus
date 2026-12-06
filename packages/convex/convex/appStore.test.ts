// @vitest-environment node
/// <reference types="vite/client" />
import { createPrivateKey, sign as signData } from "node:crypto";
import {
  appStoreEnvironmentFor,
  appStoreProductId,
  appStoreProductIds,
  appStoreProductPlan,
  billingStatusFromAppStore,
  bytesToBase64Url,
  readAppStoreStatuses,
} from "@itam/shared";
import { convexTest } from "convex-test";
import { afterEach, beforeAll, beforeEach, describe, expect, test, vi } from "vitest";
import { api, internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { trustedAppleRoots } from "./appStoreNotify";
import schema from "./schema";

const modules = import.meta.glob(["./**/*.ts", "!./**/*.test.ts", "!./auth.ts", "!./auth.config.ts", "!./convex.config.ts", "!./http.ts", "!./entra.ts"]);

const DAY = 24 * 60 * 60 * 1000;
const BUNDLE = "sh.nidus.app.devbuild";
const ENV_KEYS = ["APPSTORE_ISSUER_ID", "APPSTORE_KEY_ID", "APPSTORE_PRIVATE_KEY", "APPSTORE_BUNDLE_ID", "CONVEX_CLOUD_URL", "ITAM_PROD_CONVEX_DEPLOYMENT", "ITAM_LOCAL_DEV_BYPASS", "ITAM_SIGNUP_ENABLED"] as const;
let saved: Record<string, string | undefined> = {};
let privateKeyPem = "";

beforeAll(async () => {
  trustedAppleRoots.add(TEST_ROOT_SHA256);
  const pair = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]);
  const pkcs8 = new Uint8Array(await crypto.subtle.exportKey("pkcs8", pair.privateKey));
  privateKeyPem = `-----BEGIN PRIVATE KEY-----\n${btoa(String.fromCharCode(...pkcs8))}\n-----END PRIVATE KEY-----`;
});

beforeEach(() => {
  saved = Object.fromEntries(ENV_KEYS.map((key) => [key, process.env[key]]));
  process.env.APPSTORE_ISSUER_ID = "57246542-96fe-1a63-e053-0824d011072a";
  process.env.APPSTORE_KEY_ID = "ABCDEF1234";
  process.env.APPSTORE_PRIVATE_KEY = privateKeyPem;
  process.env.APPSTORE_BUNDLE_ID = BUNDLE;
  process.env.CONVEX_CLOUD_URL = "https://example-dev-123.convex.cloud";
  process.env.ITAM_PROD_CONVEX_DEPLOYMENT = "example-prod-999";
  process.env.ITAM_SIGNUP_ENABLED = "true";
  delete process.env.ITAM_LOCAL_DEV_BYPASS;
  vi.unstubAllGlobals();
});
afterEach(() => {
  vi.unstubAllGlobals();
  for (const key of ENV_KEYS) {
    if (saved[key] === undefined) delete process.env[key];
    else process.env[key] = saved[key];
  }
});

/** A JWS-shaped string with no signature, like the device sends to `claim` (which refetches from Apple). */
function jws(payload: unknown) {
  const encode = (value: unknown) => bytesToBase64Url(new TextEncoder().encode(JSON.stringify(value)));
  return `${encode({ alg: "ES256" })}.${encode(payload)}.c2ln`;
}

/*
 * A test-only chain shaped like Apple's (root, intermediate with the WWDR
 * marker, leaf with the App Store marker), made with openssl. Its root is
 * trusted only in this file. PLAIN_LEAF has the same key without the marker.
 */
const TEST_ROOT_SHA256 = "E5:AD:A9:5C:57:E3:1D:F0:BF:DA:6B:B0:7A:44:F7:9F:CB:14:32:93:BC:AA:64:20:8A:9D:B2:FA:1D:45:7A:81";
const TEST_ROOT =
  "MIIBXDCCAQGgAwIBAgIBATAKBggqhkjOPQQDAjAUMRIwEAYDVQQDDAlUZXN0IFJvb3QwIBcNMjYxMTMwMTk1NTAzWhgPMjEyNjExMDYxOTU1MDNaMBQxEjAQBgNVBAMMCVRlc3QgUm9vdDBZMBMGByqGSM49AgEGCCqGSM49AwEHA0IABJE2Sy1nlQVzpUucP2VMSKiwlgHD6xcH9D2MS8lXzbpYqqTLGzBtocMW/+t5vTfLRvCbMNK3Pfmr0MrbcmLiDnqjQjBAMA8GA1UdEwEB/wQFMAMBAf8wDgYDVR0PAQH/BAQDAgEGMB0GA1UdDgQWBBSHkzzz7hUL5GdEkCuDYRaV27lMXjAKBggqhkjOPQQDAgNJADBGAiEA0WQKpr71HqjW/Oogh+YhciT1fOMoZnWK77xKaI/luVQCIQC8jZizuB/aHOjKiXX3btihupxN6PHOpEcNCAXryEiKrA==";
const TEST_INTERMEDIATE =
  "MIIBmjCCAT+gAwIBAgIBAjAKBggqhkjOPQQDAjAUMRIwEAYDVQQDDAlUZXN0IFJvb3QwIBcNMjYxMTMwMTk1NTAzWhgPMjEyNjExMDYxOTU1MDNaMBwxGjAYBgNVBAMMEVRlc3QgSW50ZXJtZWRpYXRlMFkwEwYHKoZIzj0CAQYIKoZIzj0DAQcDQgAEEitcqsKQjDFqD8VHvQMFk9fViK2JvLxtd+uUBrzqjKNG0r9x85Rf22lW32/lQYPnF0qIN74X1RYPEzQlFJq5f6N4MHYwEgYDVR0TAQH/BAgwBgEB/wIBADAOBgNVHQ8BAf8EBAMCAQYwHQYDVR0OBBYEFHmEUKNkwpZ+RJiceHB8oDQRaTLzMB8GA1UdIwQYMBaAFIeTPPPuFQvkZ0SQK4NhFpXbuUxeMBAGCiqGSIb3Y2QGAgEEAgUAMAoGCCqGSM49BAMCA0kAMEYCIQCQykwCPuMbvxniHadxDxTISEaa7qbJnTUQEDaGcSS8RwIhAOqmxN8Rzwvqw2hCL5bx2gpEcV5Haq53Z5TVUXRO/+0h";
const TEST_LEAF =
  "MIIBkzCCATmgAwIBAgIBAzAKBggqhkjOPQQDAjAcMRowGAYDVQQDDBFUZXN0IEludGVybWVkaWF0ZTAgFw0yNjExMzAxOTU1MDNaGA8yMTI2MTEwNjE5NTUwM1owFDESMBAGA1UEAwwJVGVzdCBMZWFmMFkwEwYHKoZIzj0CAQYIKoZIzj0DAQcDQgAEaJg3ysFeXgFjO/qcQYepIPXJh01INK/bIZTsGYQb0VIJdGSJ3VAPizSxMK4wSrTw0t52kb4Kh8DWCZxCa29iaaNyMHAwDAYDVR0TAQH/BAIwADAOBgNVHQ8BAf8EBAMCB4AwHQYDVR0OBBYEFNtrpyj+iiebH38NFYmtHOcWdz5QMB8GA1UdIwQYMBaAFHmEUKNkwpZ+RJiceHB8oDQRaTLzMBAGCiqGSIb3Y2QGCwEEAgUAMAoGCCqGSM49BAMCA0gAMEUCIFyEWyYCZzq0Q4pQ5HBpxKR09MjzBaKAg5vI5fbjzOTcAiEAzQ/bGu5Dej10xkykzuJilDiySad5BSLH/Z/33CCAuxY=";
const PLAIN_LEAF =
  "MIIBPzCB56ADAgECAgEEMAoGCCqGSM49BAMCMBwxGjAYBgNVBAMMEVRlc3QgSW50ZXJtZWRpYXRlMCAXDTI2MTEzMDE5NTUwM1oYDzIxMjYxMTA2MTk1NTAzWjAUMRIwEAYDVQQDDAlUZXN0IExlYWYwWTATBgcqhkjOPQIBBggqhkjOPQMBBwNCAARomDfKwV5eAWM7+pxBh6kg9cmHTUg0r9shlOwZhBvRUgl0ZIndUA+LNLEwrjBKtPDS3naRvgqHwNYJnEJrb2JpoyAwHjAMBgNVHRMBAf8EAjAAMA4GA1UdDwEB/wQEAwIHgDAKBggqhkjOPQQDAgNHADBEAiARCzGCMn981tkqk3/kRfESrj5zfwBBO/UxkppkYBbbCQIgQkrZbPqyWs7uJH6P83axfRp66m8bpTF/iJIbVHWpYDQ=";
const TEST_LEAF_KEY = createPrivateKey(
  "-----BEGIN PRIVATE KEY-----\nMIGHAgEAMBMGByqGSM49AgEGCCqGSM49AwEHBG0wawIBAQQghmC8iLA/ljCdOX0i\n1tKOPDwuv8X/9ei8fFN8cJT8qiqhRANCAARomDfKwV5eAWM7+pxBh6kg9cmHTUg0\nr9shlOwZhBvRUgl0ZIndUA+LNLEwrjBKtPDS3naRvgqHwNYJnEJrb2Jp\n-----END PRIVATE KEY-----",
);

/** A JWS signed by the test leaf, the way the App Store signs. */
function signedJws(payload: Record<string, unknown>, chain = [TEST_LEAF, TEST_INTERMEDIATE, TEST_ROOT]) {
  const encode = (value: unknown) => bytesToBase64Url(new TextEncoder().encode(JSON.stringify(value)));
  const input = `${encode({ alg: "ES256", x5c: chain })}.${encode({ signedDate: Date.now(), ...payload })}`;
  const signature = signData("sha256", Buffer.from(input), { key: TEST_LEAF_KEY, dsaEncoding: "ieee-p1363" });
  return `${input}.${bytesToBase64Url(new Uint8Array(signature))}`;
}

/** A signed V2 server notification body for the test purchase. */
function notification(type: string, options: { environment?: string; bundle?: string; chain?: string[] } = {}) {
  const transaction = signedJws({ transactionId: "20000000000000019", originalTransactionId: "2000000000000001" }, options.chain);
  const signedPayload = signedJws(
    {
      notificationType: type,
      notificationUUID: crypto.randomUUID(),
      data: { bundleId: options.bundle ?? BUNDLE, environment: options.environment ?? "Sandbox", signedTransactionInfo: transaction },
    },
    options.chain,
  );
  return JSON.stringify({ signedPayload });
}

type Sub = { original?: string; product?: string; status?: number; token?: string | null; autoRenew?: boolean; revoked?: number | null; bundle?: string; environment?: string };

function statuses(sub: Sub = {}) {
  const original = sub.original ?? "2000000000000001";
  return {
    environment: sub.environment ?? "Sandbox",
    bundleId: sub.bundle ?? BUNDLE,
    data: [
      {
        subscriptionGroupIdentifier: "21000001",
        lastTransactions: [
          {
            originalTransactionId: original,
            status: sub.status ?? 1,
            signedTransactionInfo: jws({
              transactionId: `${original}9`,
              originalTransactionId: original,
              productId: sub.product ?? appStoreProductId(BUNDLE, "team", "month"),
              bundleId: sub.bundle ?? BUNDLE,
              environment: sub.environment ?? "Sandbox",
              appAccountToken: sub.token === undefined ? null : sub.token,
              expiresDate: Date.now() + 365 * DAY,
              ...(sub.revoked ? { revocationDate: sub.revoked } : {}),
            }),
            signedRenewalInfo: jws({ autoRenewStatus: sub.autoRenew === false ? 0 : 1 }),
          },
        ],
      },
    ],
  };
}

/** A fake App Store Server API answering `GET /inApps/v1/subscriptions/{id}` with `answer`. */
function fakeApple(answer: () => { status?: number; json: unknown }) {
  const calls: Array<{ url: string; auth: string | null }> = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: string | URL, init?: RequestInit) => {
      calls.push({ url: String(input), auth: new Headers(init?.headers).get("authorization") });
      const result = answer();
      return new Response(JSON.stringify(result.json), { status: result.status ?? 200, headers: { "content-type": "application/json" } });
    }),
  );
  return calls;
}

function setup() {
  return convexTest(schema, modules);
}
type T = ReturnType<typeof setup>;

/** The operator switch (Billing → In-app purchase), off by default. */
async function setSales(t: T, appStoreEnabled: boolean) {
  await t.run(async (ctx) => {
    const settingsJson = JSON.stringify({ billing: { appStoreEnabled } });
    const row = await ctx.db.query("platformSettings").withIndex("by_key", (q) => q.eq("key", "global")).unique();
    if (row) await ctx.db.patch(row._id, { settingsJson, updatedAt: Date.now() });
    else await ctx.db.insert("platformSettings", { key: "global", settingsJson, updatedAt: Date.now() });
  });
}

async function company(t: T, slug = "acme", billing: Record<string, unknown> | null = { plan: "business", status: "trialing", trialEndsAt: Date.now() + 10 * DAY }) {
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
      await ctx.db.insert("companyBilling", { tenantId: tenant._id, plan: "starter", interval: "month", addons: [], status: "active", createdAt: now, updatedAt: now, ...billing } as never);
    });
  }
  await setSales(t, true);
  return { tenant, admin: t.withIdentity({ subject: owner.betterAuthUserId }) };
}

async function billingRow(t: T, tenantId: Id<"tenants">) {
  return (await t.run(async (ctx) => ctx.db.query("companyBilling").withIndex("by_tenant", (q) => q.eq("tenantId", tenantId)).unique()))!;
}

const PURCHASE = jws({ transactionId: "20000000000000019", originalTransactionId: "2000000000000001" });

describe("shared App Store rules", () => {
  test("product ids carry the bundle id, plan and interval", () => {
    expect(appStoreProductId("sh.nidus.app.prod", "team", "year")).toBe("sh.nidus.app.prod.plan.team.year");
    expect(appStoreProductIds(BUNDLE)).toHaveLength(4);
    expect(appStoreProductIds(BUNDLE)).not.toContain(`${BUNDLE}.plan.team.year`);
    expect(appStoreProductPlan(BUNDLE, `${BUNDLE}.plan.business.month`)).toEqual({ plan: "business", interval: "month" });
    expect(appStoreProductPlan(BUNDLE, "sh.nidus.app.prod.plan.business.month")).toBeNull();
    expect(appStoreProductPlan(BUNDLE, `${BUNDLE}.plan.enterprise.month`)).toBeNull();
    expect(appStoreProductPlan(BUNDLE, `${BUNDLE}.plan.team.week`)).toBeNull();
    // Team and Business yearly are sold on the web, so the app never accepts them.
    expect(appStoreProductPlan(BUNDLE, `${BUNDLE}.plan.team.year`)).toBeNull();
    expect(appStoreProductPlan(BUNDLE, `${BUNDLE}.plan.business.year`)).toBeNull();
    expect(appStoreProductPlan(BUNDLE, `${BUNDLE}.plan.starter.year`)).toEqual({ plan: "starter", interval: "year" });
    expect(appStoreProductPlan(BUNDLE, `${BUNDLE}.plan.team.year.extra`)).toBeNull();
  });

  test("Production only on prod Convex", () => {
    expect(appStoreEnvironmentFor("https://example-prod-999.convex.cloud", "example-prod-999")).toBe("Production");
    expect(appStoreEnvironmentFor("https://example-dev-123.convex.cloud", "example-prod-999")).toBe("Sandbox");
    expect(appStoreEnvironmentFor("https://example-prod-999.convex.cloud", undefined)).toBe("Sandbox");
    expect(appStoreEnvironmentFor(undefined, "example-prod-999")).toBe("Sandbox");
  });

  test("statuses map to ours", () => {
    expect(billingStatusFromAppStore(1)).toBe("active");
    expect(billingStatusFromAppStore(3)).toBe("past_due");
    expect(billingStatusFromAppStore(4)).toBe("past_due");
    expect(billingStatusFromAppStore(2)).toBe("canceled");
    expect(billingStatusFromAppStore(5)).toBe("canceled");
  });

  test("reads the matching subscription from the API answer", () => {
    const snapshot = readAppStoreStatuses(statuses({ token: "ABC" }), "2000000000000001");
    expect(snapshot).toMatchObject({ productId: `${BUNDLE}.plan.team.month`, status: 1, autoRenew: true, appAccountToken: "abc", environment: "Sandbox" });
    expect(readAppStoreStatuses(statuses(), "999")).toBeNull();
    expect(readAppStoreStatuses({ nope: true }, "2000000000000001")).toBeNull();
  });
});

describe("in-app purchase", () => {
  test("stays off until an operator turns it on, and existing subscriptions keep syncing", async () => {
    const t = setup();
    const { tenant, admin } = await company(t);
    await setSales(t, false);
    await expect(admin.mutation(api.appStore.purchaseToken, {})).rejects.toThrow(/can't be bought in the app yet/);
    expect((await admin.query(api.billing.mine, {})).payment.appStoreAvailable).toBe(false);

    await setSales(t, true);
    const { token } = await admin.mutation(api.appStore.purchaseToken, {});
    expect((await admin.query(api.billing.mine, {})).payment.appStoreAvailable).toBe(true);
    // Turned off again after a purchase: Apple's updates still apply to that subscription.
    await setSales(t, false);
    fakeApple(() => ({ json: statuses({ token }) }));
    const body = notification("SUBSCRIBED");
    expect(await t.action(internal.appStoreNotify.receiveNotification, { body })).toEqual({ status: 200, message: "applied" });
    expect(await billingRow(t, tenant._id)).toMatchObject({ plan: "team", appleStatus: 1 });
  });

  test("the company token is made once, for admins", async () => {
    const t = setup();
    const { admin } = await company(t);
    const first = await admin.mutation(api.appStore.purchaseToken, {});
    expect(first.token).toMatch(/^[0-9a-f-]{36}$/);
    expect(await admin.mutation(api.appStore.purchaseToken, {})).toEqual(first);
  });

  test("refuses while Stripe bills the company, and for legacy companies", async () => {
    const t = setup();
    const { admin } = await company(t, "acme", { plan: "team", status: "active", stripeCustomerId: "cus_1", stripeSubscriptionId: "sub_1", stripeStatus: "active" });
    await expect(admin.mutation(api.appStore.purchaseToken, {})).rejects.toThrow(/pays through Stripe/);
    const legacy = await company(t, "legacy", null);
    await expect(legacy.admin.mutation(api.appStore.purchaseToken, {})).rejects.toThrow(/early access/);
  });

  test("a claimed purchase moves the trial onto the plan Apple confirms", async () => {
    const t = setup();
    const { tenant, admin } = await company(t);
    const { token } = await admin.mutation(api.appStore.purchaseToken, {});
    const calls = fakeApple(() => ({ json: statuses({ token }) }));

    expect(await admin.action(api.appStore.claim, { signedTransaction: PURCHASE })).toEqual({ status: "applied", plan: "team" });
    expect(calls[0]!.url).toBe("https://api.storekit-sandbox.itunes.apple.com/inApps/v1/subscriptions/20000000000000019");
    expect(calls[0]!.auth).toMatch(/^Bearer [\w-]+\.[\w-]+\.[\w-]+$/);
    const row = await billingRow(t, tenant._id);
    expect(row).toMatchObject({ plan: "team", interval: "month", status: "active", appleOriginalTransactionId: "2000000000000001", appleStatus: 1 });
    expect(row.trialEndsAt).toBeUndefined();

    const mine = await admin.query(api.billing.mine, {});
    expect(mine.payment).toMatchObject({ source: "apple", appStoreAvailable: true, apple: { live: true, autoRenew: true } });
    expect(await admin.query(api.billing.trialNotice, {})).toBeNull();
  });

  test("a purchase made with another company's token is ignored", async () => {
    const t = setup();
    const { tenant, admin } = await company(t);
    await admin.mutation(api.appStore.purchaseToken, {});
    fakeApple(() => ({ json: statuses({ token: "11111111-2222-4333-8444-555555555555" }) }));
    expect(await admin.action(api.appStore.claim, { signedTransaction: PURCHASE })).toMatchObject({ status: "ignored" });
    expect((await billingRow(t, tenant._id)).status).toBe("trialing");
  });

  test("another app or environment never changes a company", async () => {
    const t = setup();
    const { tenant, admin } = await company(t);
    const { token } = await admin.mutation(api.appStore.purchaseToken, {});
    fakeApple(() => ({ json: statuses({ token, environment: "Production" }) }));
    expect(await admin.action(api.appStore.claim, { signedTransaction: PURCHASE })).toMatchObject({ status: "ignored" });
    fakeApple(() => ({ json: statuses({ token, bundle: "sh.nidus.app.prod", product: "sh.nidus.app.prod.plan.team.month" }) }));
    expect(await admin.action(api.appStore.claim, { signedTransaction: PURCHASE })).toMatchObject({ status: "ignored" });
    expect((await billingRow(t, tenant._id)).status).toBe("trialing");
  });

  test("prod falls back to the sandbox for App Review and TestFlight; dev never takes production", async () => {
    process.env.CONVEX_CLOUD_URL = "https://example-prod-999.convex.cloud";
    process.env.APPSTORE_BUNDLE_ID = BUNDLE;
    const t = setup();
    const { tenant, admin } = await company(t, "appreview");
    const { token } = await admin.mutation(api.appStore.purchaseToken, {});
    const calls = fakeApple(() =>
      calls.length === 1 ? { status: 404, json: { errorCode: 4040010 } } : { json: statuses({ token, environment: "Sandbox" }) },
    );
    expect(await admin.action(api.appStore.claim, { signedTransaction: PURCHASE })).toMatchObject({ status: "applied", plan: "team" });
    expect(calls.map((call) => new URL(call.url).host)).toEqual(["api.storekit.itunes.apple.com", "api.storekit-sandbox.itunes.apple.com"]);
    expect(await billingRow(t, tenant._id)).toMatchObject({ plan: "team", status: "active", appleEnvironment: "Sandbox" });
  });

  test("on prod a sandbox (free) purchase only counts for the App Review company", async () => {
    process.env.CONVEX_CLOUD_URL = "https://example-prod-999.convex.cloud";
    const t = setup();
    const { tenant, admin } = await company(t);
    const { token } = await admin.mutation(api.appStore.purchaseToken, {});
    fakeApple(() => ({ json: statuses({ token, environment: "Sandbox" }) }));
    expect(await admin.action(api.appStore.claim, { signedTransaction: PURCHASE })).toMatchObject({ status: "ignored" });
    expect((await billingRow(t, tenant._id)).status).toBe("trialing");
    await t.run(async (ctx) => ctx.db.patch(tenant._id, { slug: "appreview" }));
    expect(await admin.action(api.appStore.claim, { signedTransaction: PURCHASE })).toMatchObject({ status: "applied" });
  });

  test("forged or unsigned notifications are dropped without calling Apple", async () => {
    const t = setup();
    const { admin } = await company(t);
    const { token } = await admin.mutation(api.appStore.purchaseToken, {});
    const calls = fakeApple(() => ({ json: statuses({ token }) }));
    const unsigned = JSON.stringify({ signedPayload: jws({ notificationType: "SUBSCRIBED", data: { bundleId: BUNDLE, environment: "Sandbox", signedTransactionInfo: PURCHASE } }) });
    const tampered = (() => {
      const body = JSON.parse(notification("SUBSCRIBED")) as { signedPayload: string };
      const [header, , signature] = body.signedPayload.split(".");
      const payload = bytesToBase64Url(new TextEncoder().encode(JSON.stringify({ notificationType: "SUBSCRIBED", data: { bundleId: BUNDLE, environment: "Sandbox", signedTransactionInfo: PURCHASE } })));
      return JSON.stringify({ signedPayload: `${header}.${payload}.${signature}` });
    })();
    for (const body of [
      unsigned,
      tampered,
      // The leaf lacks Apple's App Store marker.
      notification("SUBSCRIBED", { chain: [PLAIN_LEAF, TEST_INTERMEDIATE, TEST_ROOT] }),
      // The chain does not end in a trusted root (the intermediate posing as one).
      notification("SUBSCRIBED", { chain: [TEST_LEAF, TEST_INTERMEDIATE, TEST_INTERMEDIATE] }),
      // Signed, but for another app or environment.
      notification("SUBSCRIBED", { bundle: "com.example.other" }),
      notification("SUBSCRIBED", { environment: "Production" }),
    ]) {
      expect(await t.action(internal.appStoreNotify.receiveNotification, { body })).toEqual({ status: 200, message: "ignored" });
    }
    expect(calls).toHaveLength(0);
    expect(await t.action(internal.appStoreNotify.receiveNotification, { body: notification("SUBSCRIBED") })).toEqual({ status: 200, message: "applied" });
    expect(calls).toHaveLength(1);
  });

  test("notifications refetch: auto-renew off, then expiry drops to Free limits", async () => {
    const t = setup();
    const { tenant, admin } = await company(t);
    const { token } = await admin.mutation(api.appStore.purchaseToken, {});
    let current: Sub = { token };
    fakeApple(() => ({ json: statuses(current) }));
    await admin.action(api.appStore.claim, { signedTransaction: PURCHASE });

    const body = notification("DID_CHANGE_RENEWAL_STATUS");
    current = { token, autoRenew: false };
    expect(await t.action(internal.appStoreNotify.receiveNotification, { body })).toEqual({ status: 200, message: "applied" });
    expect(await billingRow(t, tenant._id)).toMatchObject({ status: "active", cancelAtPeriodEnd: true, appleAutoRenew: false });

    current = { token, status: 2 };
    await t.action(internal.appStoreNotify.receiveNotification, { body });
    expect(await billingRow(t, tenant._id)).toMatchObject({ status: "canceled", appleStatus: 2 });
    expect((await admin.query(api.billing.mine, {})).payment.source).toBeNull();
  });

  test("a refund cancels; an Apple failure asks Apple to retry", async () => {
    const t = setup();
    const { tenant, admin } = await company(t);
    const { token } = await admin.mutation(api.appStore.purchaseToken, {});
    let answer: { status?: number; json: unknown } = { json: statuses({ token }) };
    fakeApple(() => answer);
    await admin.action(api.appStore.claim, { signedTransaction: PURCHASE });
    const body = notification("REFUND");

    answer = { status: 500, json: { errorCode: 5000000 } };
    expect(await t.action(internal.appStoreNotify.receiveNotification, { body })).toEqual({ status: 500, message: "retry" });

    answer = { json: statuses({ token, status: 5, revoked: Date.now() }) };
    await t.action(internal.appStoreNotify.receiveNotification, { body });
    expect((await billingRow(t, tenant._id)).status).toBe("canceled");
    expect(await t.action(internal.appStoreNotify.receiveNotification, { body: "{}" })).toEqual({ status: 200, message: "ignored" });
  });

  test("Stripe checkout refuses while the App Store bills the company", async () => {
    const t = setup();
    process.env.STRIPE_SECRET_KEY = "sk_test_fake";
    try {
      const { admin } = await company(t);
      const { token } = await admin.mutation(api.appStore.purchaseToken, {});
      fakeApple(() => ({ json: statuses({ token }) }));
      await admin.action(api.appStore.claim, { signedTransaction: PURCHASE });
      await expect(admin.action(api.stripe.choosePlan, { plan: "business", interval: "month", addons: [] })).rejects.toThrow(/App Store/);
    } finally {
      delete process.env.STRIPE_SECRET_KEY;
    }
  });
});
