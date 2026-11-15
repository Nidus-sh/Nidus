import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { securityHeaders } from "./security-headers.ts";

test("pages cannot be framed and send HSTS only over https", () => {
  const https = securityHeaders("https:");
  assert.equal(https["X-Frame-Options"], "DENY");
  assert.match(https["Content-Security-Policy"]!, /frame-ancestors 'none'/);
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
