import assert from "node:assert/strict";
import test from "node:test";
import { appleAppSiteAssociation } from "./app-links.ts";

test("apple-app-site-association claims only the sign-in callback and app signup links for the Nidus app", () => {
  const file = appleAppSiteAssociation();
  assert.deepEqual(file.applinks.details[0]!.appIDs, ["5NGS826ZP7.sh.nidus.app.prod", "5NGS826ZP7.sh.nidus.app.devbuild"]);
  const components = file.applinks.details[0]!.components;
  assert.deepEqual(components.map((row) => row["/"]), ["/mobile/sso/callback*", "/start/confirm"]);
  // A web signup's link (no app=1) stays in the browser.
  assert.deepEqual((components[1] as { "?"?: unknown })["?"], { app: "1" });
  assert.deepEqual(file.webcredentials.apps, file.applinks.details[0]!.appIDs);
});
