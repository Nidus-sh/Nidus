import assert from "node:assert/strict";
import test from "node:test";
import { androidAssetLinks, appleAppSiteAssociation, parseAndroidFingerprints } from "./app-links.ts";

test("apple-app-site-association claims only the sign-in callback and app signup links for the Nidus app", () => {
  assert.deepEqual(appleAppSiteAssociation(""), { applinks: { details: [] }, webcredentials: { apps: [] } });
  const file = appleAppSiteAssociation("TEAM123456");
  assert.deepEqual(file.applinks.details[0]!.appIDs, ["TEAM123456.sh.nidus.app.prod", "TEAM123456.sh.nidus.app.devbuild"]);
  const components = file.applinks.details[0]!.components;
  assert.deepEqual(components.map((row) => row["/"]), ["/mobile/sso/callback*", "/start/confirm"]);
  // A web signup's link (no app=1) stays in the browser.
  assert.deepEqual((components[1] as { "?"?: unknown })["?"], { app: "1" });
  assert.deepEqual(file.webcredentials.apps, file.applinks.details[0]!.appIDs);
});

test("assetlinks.json emits entries for prod and dev Android packages only when valid SHA-256 fingerprints exist", () => {
  assert.deepEqual(androidAssetLinks([]), []);
  const fp = "AA:BB:CC:DD:EE:FF:00:11:22:33:44:55:66:77:88:99:AA:BB:CC:DD:EE:FF:00:11:22:33:44:55:66:77:88:99";
  assert.deepEqual(parseAndroidFingerprints(`${fp.toLowerCase()}, invalid`), [fp]);
  const statements = androidAssetLinks([fp]);
  assert.equal(statements.length, 2);
  assert.deepEqual(
    statements.map((s) => s.target.package_name),
    ["sh.nidus.app", "sh.nidus.app.devbuild"],
  );
  assert.deepEqual(statements[0]!.target.sha256_cert_fingerprints, [fp]);
});
