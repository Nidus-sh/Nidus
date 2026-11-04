import assert from "node:assert/strict";
import { test } from "node:test";
import { initialSignInCompany, signInRedirectSearch } from "./sign-in-company.ts";

test("explicit company search param wins", () => {
  assert.equal(initialSignInCompany("acme", { kind: "company", slug: "other" }), "acme");
});

test("blank company falls back to the company host", () => {
  assert.equal(initialSignInCompany("", { kind: "company", slug: "acme" }), "acme");
  assert.equal(initialSignInCompany(undefined, { kind: "company", slug: "acme" }), "acme");
  assert.equal(initialSignInCompany("  ", { kind: "company", slug: "acme" }), "acme");
});

test("apex and platform hosts start blank", () => {
  assert.equal(initialSignInCompany("", { kind: "apex" }), "");
  assert.equal(initialSignInCompany("", { kind: "platform" }), "");
  assert.equal(initialSignInCompany("", undefined), "");
});

test("sign-in redirects keep the host company and the return path", () => {
  assert.deepEqual(signInRedirectSearch({ kind: "company", slug: "acme" }, "/scan"), { company: "acme", redirect: "/scan" });
  assert.deepEqual(signInRedirectSearch({ kind: "apex" }, "/assets"), { redirect: "/assets" });
});

test("bare sign-in on a company host starts with the host's company", () => {
  assert.equal(initialSignInCompany(undefined, { kind: "company", slug: "peopleinc" }), "peopleinc");
  assert.equal(initialSignInCompany("  ", { kind: "company", slug: "peopleinc" }), "peopleinc");
  assert.equal(initialSignInCompany(undefined, { kind: "apex" }), "");
});

test("apex redirect search never carries an empty company", () => {
  assert.ok(!("company" in signInRedirectSearch({ kind: "apex" }, "/")));
  assert.ok(!("company" in signInRedirectSearch(undefined, "/")));
});
