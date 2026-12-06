import assert from "node:assert/strict";
import test from "node:test";
import { isIosSafari, isPreAuthPath, isStandalone, updateDecision } from "./pwa-client.ts";

const IPHONE_SAFARI =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1";
const IPAD_DESKTOP_MODE =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Safari/605.1.15";
const IPHONE_CHROME =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/138.0 Mobile/15E148 Safari/604.1";
const ANDROID_CHROME =
  "Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/138.0 Mobile Safari/537.36";

test("the iOS add-to-home-screen hint targets iPhone and iPad Safari only", () => {
  assert.equal(isIosSafari(IPHONE_SAFARI, 5), true);
  assert.equal(isIosSafari(IPAD_DESKTOP_MODE, 5), true, "iPadOS reports a Mac UA with touch");
  assert.equal(isIosSafari(IPAD_DESKTOP_MODE, 0), false, "a real Mac is not iOS");
  assert.equal(isIosSafari(IPHONE_CHROME, 5), false);
  assert.equal(isIosSafari(ANDROID_CHROME, 5), false);
});

test("standalone detection is SSR-safe", () => {
  assert.equal(isStandalone(), false);
});

test("an update toast only appears for a build this browser has not run, after the page is in use", () => {
  const base = { version: "new123", seenVersions: ["old456"], pathname: "/assets", msSinceLoad: 60_000, interacted: true };
  assert.equal(updateDecision(base), "prompt");
  assert.equal(updateDecision({ ...base, version: "old456" }), "ignore", "a stale sw.js is not offered again");
  assert.equal(updateDecision({ ...base, msSinceLoad: 2_000, interacted: false }), "apply", "a fresh, untouched page switches quietly");
  assert.equal(updateDecision({ ...base, msSinceLoad: 2_000, interacted: true }), "prompt");
  assert.equal(updateDecision({ ...base, pathname: "/sign-in" }), "defer", "no toast before sign-in");
  assert.equal(updateDecision({ ...base, version: null }), "prompt", "an older worker that cannot report a version still updates");
});

test("pre-auth paths", () => {
  assert.equal(isPreAuthPath("/sign-in"), true);
  assert.equal(isPreAuthPath("/reset-password"), true);
  assert.equal(isPreAuthPath("/sign-in-help"), false);
  assert.equal(isPreAuthPath("/assets"), false);
});
