import assert from "node:assert/strict";
import test from "node:test";
import { alertAge, alertWebHref } from "./alert-links.ts";

test("alertWebHref maps field-app asset paths to the web asset page", () => {
  assert.equal(alertWebHref("/asset/abc123"), "/assets/abc123");
  assert.equal(alertWebHref("/asset/abc123/"), "/assets/abc123");
});

test("alertWebHref keeps web paths as they are", () => {
  assert.equal(alertWebHref("/discovery"), "/discovery");
  assert.equal(alertWebHref("/admin/integrations"), "/admin/integrations");
  assert.equal(alertWebHref("/assets/abc123"), "/assets/abc123");
});

test("alertWebHref drops empty and off-site links", () => {
  assert.equal(alertWebHref(null), null);
  assert.equal(alertWebHref(""), null);
  assert.equal(alertWebHref("https://evil.example/phish"), null);
  assert.equal(alertWebHref("//evil.example"), null);
  assert.equal(alertWebHref("/\\evil.example"), null);
  assert.equal(alertWebHref("javascript:alert(1)"), null);
});

test("alertAge reads as a short relative time", () => {
  const now = 1_800_000_000_000;
  assert.equal(alertAge(now - 10_000, now), "just now");
  assert.equal(alertAge(now - 5 * 60_000, now), "5m ago");
  assert.equal(alertAge(now - 3 * 3_600_000, now), "3h ago");
  assert.equal(alertAge(now - 2 * 86_400_000, now), "2d ago");
});
