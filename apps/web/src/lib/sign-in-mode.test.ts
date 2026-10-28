import assert from "node:assert/strict";
import test from "node:test";
import { signInMode } from "./sign-in-mode.ts";

test("non-SSO company shows password only", () => {
  assert.deepEqual(
    signInMode({ found: true, ssoAddonEnabled: false, ssoConfigured: false, microsoftEnabled: false, passwordEnabled: true }),
    { showPassword: true, showMicrosoft: false, showUnconfigured: false },
  );
});

test("SSO configured company shows Microsoft only", () => {
  assert.deepEqual(
    signInMode({ found: true, ssoAddonEnabled: true, ssoConfigured: true, microsoftEnabled: true, passwordEnabled: false }),
    { showPassword: false, showMicrosoft: true, showUnconfigured: false },
  );
});

test("SSO requested but not configured still allows password", () => {
  assert.deepEqual(
    signInMode({ found: true, ssoAddonEnabled: true, ssoConfigured: false, microsoftEnabled: true, passwordEnabled: true }),
    { showPassword: true, showMicrosoft: true, showUnconfigured: false },
  );
});

test("loading keeps Microsoft visible, unknown company shows neither", () => {
  assert.deepEqual(signInMode(undefined), { showPassword: false, showMicrosoft: true, showUnconfigured: false });
  assert.deepEqual(
    signInMode({ found: false, ssoAddonEnabled: false, ssoConfigured: false, microsoftEnabled: false, passwordEnabled: false }),
    { showPassword: false, showMicrosoft: false, showUnconfigured: false },
  );
});
