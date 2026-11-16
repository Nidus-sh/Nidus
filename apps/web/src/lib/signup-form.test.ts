import assert from "node:assert/strict";
import { test } from "node:test";
import { canSubmit, cleanSlugInput, planChoice, signupProblems, signupRequestBody, slugFromName, slugHint, type SignupForm } from "./signup-form.ts";

const FORM: SignupForm = {
  name: "Northwind Traders",
  slug: "northwind",
  ownerName: "Nora Owner",
  email: "Nora@Northwind.example",
  password: "a-long-password-1",
  pick: "trial",
  interval: "month",
};

const available = { status: "available" as const, message: "Available.", url: "https://northwind.nidus.sh", signupEnabled: true };

test("a clean form with an available subdomain can be sent", () => {
  assert.deepEqual(signupProblems(FORM, available, "northwind"), {});
  assert.equal(canSubmit(FORM, available, "northwind"), true);
});

test("taken and reserved subdomains are rejected", () => {
  const taken = { status: "taken" as const, message: "That subdomain is taken.", url: null, signupEnabled: true };
  const reserved = { status: "reserved" as const, message: "That subdomain is reserved.", url: null, signupEnabled: true };
  assert.equal(signupProblems(FORM, taken, "northwind").slug, "That subdomain is taken.");
  assert.equal(canSubmit(FORM, taken, "northwind"), false);
  assert.equal(canSubmit({ ...FORM, slug: "admin" }, reserved, "admin"), false);
  assert.deepEqual(slugHint("admin", reserved, "admin"), { tone: "bad", text: "That subdomain is reserved." });
});

test("waits for the check of the subdomain as typed now", () => {
  assert.equal(canSubmit(FORM, undefined, ""), false);
  assert.equal(canSubmit({ ...FORM, slug: "northwind-2" }, available, "northwind"), false);
  assert.deepEqual(slugHint("northwind-2", available, "northwind"), { tone: "muted", text: "Checking…" });
  assert.deepEqual(slugHint("northwind", available, "northwind"), { tone: "ok", text: "https://northwind.nidus.sh is available." });
});

test("closed signup cannot be sent", () => {
  assert.equal(canSubmit(FORM, { ...available, signupEnabled: false }, "northwind"), false);
});

test("field problems", () => {
  const problems = signupProblems({ ...FORM, name: "N", ownerName: "", email: "nope", password: "short" }, available, "northwind");
  assert.deepEqual(Object.keys(problems).sort(), ["email", "name", "ownerName", "password"]);
  assert.ok(signupProblems({ ...FORM, password: "nora@northwind.example" }, available, "northwind").password);
});

test("subdomain from the company name and from typing", () => {
  assert.equal(slugFromName("Northwind Traders, Inc."), "northwind-traders-inc");
  assert.equal(slugFromName("Café & Co"), "cafe-and-co");
  assert.equal(cleanSlugInput("North Wind_Co!"), "north-wind-co");
});

test("plan choices and the request body", () => {
  assert.deepEqual(planChoice("trial", "year"), { kind: "trial" });
  assert.deepEqual(planChoice("free", "year"), { kind: "free" });
  assert.deepEqual(planChoice("team", "year"), { kind: "paid", plan: "team", interval: "year" });
  assert.deepEqual(signupRequestBody({ ...FORM, pick: "starter" }), {
    name: "Northwind Traders",
    slug: "northwind",
    ownerName: "Nora Owner",
    email: "nora@northwind.example",
    password: "a-long-password-1",
    plan: { kind: "paid", plan: "starter", interval: "month" },
  });
});
