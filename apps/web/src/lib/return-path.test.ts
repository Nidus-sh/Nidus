import assert from "node:assert/strict";
import test from "node:test";
import { sanitizeReturnPath } from "../../../../packages/shared/src/return-path.ts";
import {
  accessGateDecision,
  backgroundRefreshFailure,
  cleanRefreshError,
  REVOKED_SESSION_RELOAD_WINDOW_MS,
  revokedSessionAction,
} from "./access-gate-state.ts";

test("keeps a same-origin path with query and hash", () => {
  assert.equal(sanitizeReturnPath("/admin/branding"), "/admin/branding");
  assert.equal(sanitizeReturnPath("/admin/branding?tab=logo#top"), "/admin/branding?tab=logo#top");
  assert.equal(sanitizeReturnPath("/dashboard"), "/dashboard");
  assert.equal(sanitizeReturnPath("/assets/abc?x=1&y=2"), "/assets/abc?x=1&y=2");
});

test("defaults missing or non-string return paths to /dashboard", () => {
  assert.equal(sanitizeReturnPath(undefined), "/dashboard");
  assert.equal(sanitizeReturnPath(null), "/dashboard");
  assert.equal(sanitizeReturnPath(""), "/dashboard");
  assert.equal(sanitizeReturnPath("   "), "/dashboard");
  assert.equal(sanitizeReturnPath(42), "/dashboard");
  assert.equal(sanitizeReturnPath({}), "/dashboard");
});

test("rejects absolute and protocol-relative open redirects", () => {
  assert.equal(sanitizeReturnPath("https://evil.example/admin"), "/dashboard");
  assert.equal(sanitizeReturnPath("http://evil.example"), "/dashboard");
  assert.equal(sanitizeReturnPath("//evil.example/admin"), "/dashboard");
  assert.equal(sanitizeReturnPath("///evil.example/admin"), "/dashboard");
  assert.equal(sanitizeReturnPath("javascript:alert(1)"), "/dashboard");
  assert.equal(sanitizeReturnPath("data:text/html,hi"), "/dashboard");
  assert.equal(sanitizeReturnPath("dashboard"), "/dashboard");
  assert.equal(sanitizeReturnPath(" /admin/branding"), "/dashboard");
});

test("rejects backslash and encoded-slash open redirects", () => {
  assert.equal(sanitizeReturnPath("/\\evil.example"), "/dashboard");
  assert.equal(sanitizeReturnPath("\\\\evil.example"), "/dashboard");
  assert.equal(sanitizeReturnPath("/admin\\branding"), "/dashboard");
  assert.equal(sanitizeReturnPath("/%2fevil.example"), "/dashboard");
  assert.equal(sanitizeReturnPath("/%2Fevil.example"), "/dashboard");
  assert.equal(sanitizeReturnPath("/%5cevil.example"), "/dashboard");
  assert.equal(sanitizeReturnPath("/%5Cevil.example"), "/dashboard");
});

test("rejects further open-redirect spellings", () => {
  assert.equal(sanitizeReturnPath("https:evil.example/admin"), "/dashboard");
  assert.equal(sanitizeReturnPath("/\\/evil.example"), "/dashboard");
  assert.equal(sanitizeReturnPath("/%2f%2fevil.example"), "/dashboard");
  assert.equal(sanitizeReturnPath("/%5c%5cevil.example"), "/dashboard");
  assert.equal(sanitizeReturnPath("\n/admin/branding"), "/dashboard");
  assert.equal(sanitizeReturnPath("/admin\u0000branding"), "/dashboard");
  assert.equal(sanitizeReturnPath(`/${"a".repeat(2048)}`), "/dashboard");
});

test("rejects whitespace/control characters and sign-in loops", () => {
  assert.equal(sanitizeReturnPath("/admin branding"), "/dashboard");
  assert.equal(sanitizeReturnPath("/ad\tmin"), "/dashboard");
  assert.equal(sanitizeReturnPath("/sign-in"), "/dashboard");
  assert.equal(sanitizeReturnPath("/sign-in?company=acme"), "/dashboard");
  assert.equal(sanitizeReturnPath("/sign-in/"), "/dashboard");
});

test("gate waits for auth loading and never trusts a pre-auth signed_out", () => {
  assert.equal(accessGateDecision({ authLoading: true, isAuthenticated: false, accessStatus: "signed_out" }), "loading");
  // Server-verified access (prefetched during SSR) renders the shell before client auth attaches.
  assert.equal(accessGateDecision({ authLoading: true, isAuthenticated: true, accessStatus: "allowed" }), "continue");
  assert.equal(accessGateDecision({ authLoading: true, isAuthenticated: false, accessStatus: "pending" }), "loading");
  assert.equal(accessGateDecision({ authLoading: false, isAuthenticated: true, accessStatus: "signed_out" }), "loading");
  assert.equal(accessGateDecision({ authLoading: false, isAuthenticated: false, accessStatus: undefined }), "loading");
  assert.equal(accessGateDecision({ authLoading: false, isAuthenticated: false, accessStatus: "signed_out" }), "signed-out");
  assert.equal(accessGateDecision({ authLoading: false, isAuthenticated: true, accessStatus: "allowed" }), "continue");
  assert.equal(accessGateDecision({ authLoading: false, isAuthenticated: true, accessStatus: "pending" }), "continue");
});

test("revoked session: reload onto a newer cookie session, else sign out, never loop", () => {
  const now = 1_000_000;
  assert.equal(revokedSessionAction({ cookieSessionLive: true, lastReloadAt: null, now }), "reload");
  assert.equal(revokedSessionAction({ cookieSessionLive: false, lastReloadAt: null, now }), "sign-out");
  assert.equal(revokedSessionAction({ cookieSessionLive: true, lastReloadAt: now - 1_000, now }), "sign-out");
  assert.equal(
    revokedSessionAction({ cookieSessionLive: true, lastReloadAt: now - REVOKED_SESSION_RELOAD_WINDOW_MS - 1, now }),
    "reload",
  );
});

test("background group refresh: retries a dropped connection, then stays quiet for allowed users", () => {
  const lost = "[CONVEX A(entra:refreshMyAccess)] Connection lost while action was in flight Called by client";
  assert.deepEqual(backgroundRefreshFailure({ message: lost, attempt: 0, accessStatus: "allowed" }), { action: "retry", delayMs: 2_000 });
  assert.deepEqual(backgroundRefreshFailure({ message: lost, attempt: 1, accessStatus: "allowed" }), { action: "retry", delayMs: 6_000 });
  assert.deepEqual(backgroundRefreshFailure({ message: lost, attempt: 2, accessStatus: "allowed" }), { action: "ignore" });
  const shown = backgroundRefreshFailure({ message: lost, attempt: 2, accessStatus: "pending" });
  assert.equal(shown.action, "show");
  assert.ok(shown.action === "show" && !shown.message.includes("CONVEX"));
});

test("background group refresh: real errors show at once, cleaned", () => {
  const failure = backgroundRefreshFailure({
    message: "[CONVEX A(entra:refreshMyAccess)] [Request ID: abc] Server Error\nUncaught Error: Graph said no Called by client",
    attempt: 0,
    accessStatus: "allowed",
  });
  assert.deepEqual(failure, { action: "show", message: "Graph said no" });
  assert.equal(cleanRefreshError(""), "Access check failed.");
});
