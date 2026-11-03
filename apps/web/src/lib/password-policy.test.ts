import assert from "node:assert/strict";
import test from "node:test";
import { accessGateDecision } from "./access-gate-state.ts";
import { localPasswordProblem } from "./password-policy.ts";

test("password policy: 12 to 128 characters, not the email", () => {
  assert.match(localPasswordProblem("short", "a@b.example") ?? "", /12/);
  assert.match(localPasswordProblem("x".repeat(129), null) ?? "", /128/);
  assert.match(localPasswordProblem("Owner@Contoso.example", "owner@contoso.example") ?? "", /email/);
  assert.equal(localPasswordProblem("a long enough passphrase", "owner@contoso.example"), null);
});

test("a temporary-password session continues to the gate (which shows the change screen)", () => {
  assert.equal(
    accessGateDecision({ authLoading: false, isAuthenticated: true, accessStatus: "password_change_required" }),
    "continue",
  );
});
