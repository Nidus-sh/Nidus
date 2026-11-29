import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { securityHeaders, withSecurityHeaders } from "./security-headers.ts";

test("pages cannot be framed and send HSTS only over https", () => {
  const https = securityHeaders("https:");
  assert.equal(https["X-Frame-Options"], "DENY");
  assert.match(https["Content-Security-Policy"]!, /frame-ancestors 'none'/);
  assert.match(https["Content-Security-Policy"]!, /object-src 'none'/);
  assert.match(https["Content-Security-Policy"]!, /form-action 'self'/);
  assert.match(https["Strict-Transport-Security"]!, /max-age=\d+/);
  assert.equal(https["Referrer-Policy"], "strict-origin-when-cross-origin");
  assert.match(https["Permissions-Policy"]!, /camera=\(self\)/);
  assert.equal(securityHeaders("http:")["Strict-Transport-Security"], undefined);
});

test("static files get the same headers", () => {
  const file = readFileSync(new URL("../../public/_headers", import.meta.url), "utf8");
  const page = securityHeaders("https:");
  for (const [name, value] of Object.entries(page)) {
    assert.ok(file.includes(`${name}: ${value}`), `${name} missing from public/_headers`);
  }
});

test("API and file responses get the headers, and a route's own header wins", () => {
  const api = withSecurityHeaders(new Response("{}", { headers: { "content-type": "application/json" } }), "https:");
  assert.equal(api.headers.get("X-Content-Type-Options"), "nosniff");
  assert.equal(api.headers.get("X-Frame-Options"), "DENY");
  assert.match(api.headers.get("Strict-Transport-Security")!, /max-age=/);
  const sandboxed = "default-src 'none'; sandbox";
  const file = withSecurityHeaders(new Response("x", { headers: { "content-security-policy": sandboxed } }), "https:");
  assert.equal(file.headers.get("Content-Security-Policy"), sandboxed);
});

test("read-only responses are copied, keeping status and cookies", async () => {
  const redirect = Response.redirect("https://acme.nidus.sh/auth-error", 302);
  assert.throws(() => redirect.headers.set("x-test", "1"));
  const out = withSecurityHeaders(redirect, "https:");
  assert.equal(out.status, 302);
  assert.equal(out.headers.get("location"), "https://acme.nidus.sh/auth-error");
  assert.equal(out.headers.get("X-Frame-Options"), "DENY");

  const upstream = new Response("ok", { status: 201, headers: [["set-cookie", "a=1"], ["set-cookie", "b=2"]] });
  Object.defineProperty(upstream, "headers", { value: Object.freeze(new Proxy(upstream.headers, {
    get(target, key) {
      if (key === "set") return () => { throw new TypeError("immutable"); };
      const value = Reflect.get(target, key, target);
      return typeof value === "function" ? value.bind(target) : value;
    },
  })) });
  const copied = withSecurityHeaders(upstream, "https:");
  assert.equal(copied.status, 201);
  assert.deepEqual(copied.headers.getSetCookie(), ["a=1", "b=2"]);
  assert.equal(copied.headers.get("X-Content-Type-Options"), "nosniff");
  assert.equal(await copied.text(), "ok");
});
