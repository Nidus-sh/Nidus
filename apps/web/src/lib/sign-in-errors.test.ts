import assert from "node:assert/strict";
import test from "node:test";
import { passwordFailureMessage } from "./sign-in-errors.ts";

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

test("a wrong password keeps the one generic message", async () => {
  assert.equal(
    await passwordFailureMessage(json(401, { code: "COMPANY_SIGN_IN_FAILED", message: "Sign-in failed." })),
    "Sign-in failed. Check the company, email and password.",
  );
});

test("an untrusted address says so instead of blaming the password", async () => {
  assert.match(await passwordFailureMessage(json(403, { code: "INVALID_ORIGIN", message: "Invalid origin" })), /This address can't sign in/);
  assert.match(await passwordFailureMessage(new Response("nope", { status: 403 })), /blocked before your password was checked/);
});
