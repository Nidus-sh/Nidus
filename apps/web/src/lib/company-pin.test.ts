import assert from "node:assert/strict";
import test from "node:test";
import { pinCompany, requestHost } from "./company-pin.ts";

test("the request host comes from the URL, not forwarded headers", () => {
  const request = new Request("https://acme.nidus.sh/manifest.webmanifest", {
    headers: { "x-forwarded-host": "victim.nidus.sh", host: "victim.nidus.sh" },
  });
  assert.equal(requestHost(request), "acme.nidus.sh");
});

test("a forged company header and cookie are replaced with the host's company", () => {
  const request = new Request("https://acme.nidus.sh/api/auth/get-session", {
    headers: { "x-itam-company": "victim", cookie: "a=1; itam_company=victim; b=2" },
  });
  const pinned = pinCompany(request, "acme");
  assert.equal(pinned.headers.get("x-itam-company"), "acme");
  assert.equal(pinned.headers.get("cookie"), "a=1; b=2; itam_company=acme");
});

test("a request with no cookies gets only the company cookie", () => {
  const pinned = pinCompany(new Request("https://acme.nidus.sh/api/auth/sign-in"), "acme");
  assert.equal(pinned.headers.get("cookie"), "itam_company=acme");
  assert.equal(pinned.headers.get("x-itam-company"), "acme");
});

test("the method and body survive pinning", async () => {
  const request = new Request("https://acme.nidus.sh/api/auth/sign-in/email", { method: "POST", body: "{\"email\":\"a@b.c\"}" });
  const pinned = pinCompany(request, "acme");
  assert.equal(pinned.method, "POST");
  assert.equal(await pinned.text(), "{\"email\":\"a@b.c\"}");
});
