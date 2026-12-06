import assert from "node:assert/strict";
import test from "node:test";
import {
  __setAnalyticsClientForTests,
  capturePageview,
  identifyAnalyticsUser,
  initAnalytics,
  isPlatformPath,
  posthogHost,
  track,
  type AnalyticsClient,
} from "./analytics.ts";

function fakeClient() {
  const calls: Array<{ method: string; args: unknown[] }> = [];
  const client: AnalyticsClient = {
    capture: (event, properties) => calls.push({ method: "capture", args: [event, properties] }),
    identify: (id) => calls.push({ method: "identify", args: [id] }),
    group: (type, key, properties) => calls.push({ method: "group", args: [type, key, properties] }),
    reset: () => calls.push({ method: "reset", args: [] }),
  };
  return { calls, client };
}

test("no-op without a configured client (no key)", async () => {
  __setAnalyticsClientForTests(null);
  assert.equal(track("signup_started", { plan: "business", trial: true }), false);
  assert.equal(track("signup_completed", { plan: "business", trial: true }), false);
  assert.equal(track("sign_in_succeeded", { method: "password" }), false);
  assert.equal(track("asset_created"), false);
  assert.equal(capturePageview("/assets"), false);
  assert.equal(identifyAnalyticsUser("user-1", "acme"), false);
  // Server / non-browser environment: init never loads the SDK.
  assert.equal(await initAnalytics(), false);
});

test("allow-list rejects unknown events and strips unlisted properties", () => {
  const { calls, client } = fakeClient();
  __setAnalyticsClientForTests(client);
  assert.throws(() => track("email_sent" as never), /Unknown analytics event/);
  assert.equal(track("asset_created", { name: "Laptop", serial: "SN-1" } as never), true);
  assert.deepEqual(calls, [{ method: "capture", args: ["asset_created", {}] }]);
  calls.length = 0;
  assert.equal(track("signup_completed", { plan: "team", trial: false, email: "a@example.com", slug: "acme" } as never), true);
  assert.deepEqual(calls, [{ method: "capture", args: ["signup_completed", { plan: "team", trial: false }] }]);
  __setAnalyticsClientForTests(null);
});

test("invalid allow-listed values fail closed instead of sending", () => {
  const { calls, client } = fakeClient();
  __setAnalyticsClientForTests(client);
  assert.equal(track("sign_in_succeeded", { method: "magic-link" } as never), false);
  assert.equal(track("signup_completed", { plan: "platinum", trial: false } as never), false);
  assert.equal(track("signup_started", { plan: "business", trial: "yes" } as never), false);
  assert.equal(track("signup_started" as never), false);
  assert.equal(track("sign_in_succeeded", { method: "passkey" }), true);
  assert.deepEqual(calls, [{ method: "capture", args: ["sign_in_succeeded", { method: "passkey" }] }]);
  __setAnalyticsClientForTests(null);
});

test("platform routes are never tracked and identify sends only id + slug", () => {
  assert.equal(isPlatformPath("/platform"), true);
  assert.equal(isPlatformPath("/platform/sign-in"), true);
  assert.equal(isPlatformPath("/platforms"), false);
  const { calls, client } = fakeClient();
  __setAnalyticsClientForTests(client);
  assert.equal(capturePageview("/platform/tenants"), false);
  assert.equal(capturePageview("/assets?serial=SN-1"), true);
  assert.equal(identifyAnalyticsUser("user-42", "acme", { ssoAddon: true }), true);
  assert.deepEqual(calls, [
    { method: "capture", args: ["$pageview", { $current_url: "/assets" }] },
    { method: "identify", args: ["user-42"] },
    { method: "group", args: ["company", "acme", { ssoAddon: true }] },
  ]);
  __setAnalyticsClientForTests(null);
});

test("host defaults to US and no key is configured by default", () => {
  assert.equal(posthogHost(), "https://us.i.posthog.com");
});
