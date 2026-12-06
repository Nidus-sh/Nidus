import assert from "node:assert/strict";
import test from "node:test";
import { signInMode } from "./sign-in-mode.ts";

test("non-SSO company shows password only", () => {
  assert.deepEqual(
    signInMode({ found: true, ssoAddonEnabled: false, ssoConfigured: false, microsoftEnabled: false, passwordEnabled: true }),
    { showPassword: true, showSso: false, showUnconfigured: false },
  );
});

test("SSO set up shows Continue with SSO only", () => {
  assert.deepEqual(
    signInMode({ found: true, ssoAddonEnabled: true, ssoConfigured: true, microsoftEnabled: true, passwordEnabled: false }),
    { showPassword: false, showSso: true, showUnconfigured: false },
  );
});

test("SSO requested but not configured stays on password", () => {
  assert.deepEqual(
    signInMode({ found: true, ssoAddonEnabled: true, ssoConfigured: false, microsoftEnabled: true, passwordEnabled: true }),
    { showPassword: true, showSso: false, showUnconfigured: false },
  );
});

test("loading, blank slug and unknown company default to password", () => {
  const passwordOnly = { showPassword: true, showSso: false, showUnconfigured: false };
  assert.deepEqual(signInMode(undefined), passwordOnly);
  assert.deepEqual(signInMode(null), passwordOnly);
  assert.deepEqual(
    signInMode({ found: false, ssoAddonEnabled: false, ssoConfigured: false, microsoftEnabled: false, passwordEnabled: false }),
    passwordOnly,
  );
});
