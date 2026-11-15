import assert from "node:assert/strict";
import test from "node:test";
import { appleAppSiteAssociation } from "./app-links.ts";

test("apple-app-site-association claims only the sign-in callback for the Nidus app", () => {
  const file = appleAppSiteAssociation();
  assert.deepEqual(file.applinks.details[0]!.appIDs, ["5NGS826ZP7.sh.nidus.app.prod", "5NGS826ZP7.sh.nidus.app.devbuild"]);
  assert.deepEqual(file.applinks.details[0]!.components.map((row) => row["/"]), ["/mobile/sso/callback*"]);
  assert.deepEqual(file.webcredentials.apps, file.applinks.details[0]!.appIDs);
});
