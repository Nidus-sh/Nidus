import assert from "node:assert/strict";
import test from "node:test";
import { auditLabel, deleteConfirmed, lifecycleActions } from "./tenant-lifecycle.ts";

test("live companies can only be archived", () => {
  for (const status of ["active", "suspended"]) {
    assert.deepEqual(lifecycleActions({ status, slugReleasedAt: null, deletionStartedAt: null }), ["archive", "archiveRelease"]);
  }
});

test("archived companies can be restored, released once, and deleted", () => {
  assert.deepEqual(lifecycleActions({ status: "archived", slugReleasedAt: null, deletionStartedAt: null }), ["restore", "release", "delete"]);
  assert.deepEqual(lifecycleActions({ status: "archived", slugReleasedAt: 1, deletionStartedAt: null }), ["restore", "delete"]);
});

test("a company being deleted only offers resume", () => {
  assert.deepEqual(lifecycleActions({ status: "archived", slugReleasedAt: 1, deletionStartedAt: 2 }), ["resume"]);
});

test("delete needs the exact subdomain", () => {
  assert.equal(deleteConfirmed("contoso", "contoso"), true);
  assert.equal(deleteConfirmed("  Contoso ", "contoso"), true);
  assert.equal(deleteConfirmed("contos", "contoso"), false);
  assert.equal(deleteConfirmed("", ""), false);
  assert.equal(deleteConfirmed("contoso-old", "contoso"), false);
});

test("audit actions read as words", () => {
  assert.equal(auditLabel("platform.company_archived"), "Company archived");
  assert.equal(auditLabel("platform.company_limits_updated"), "Company limits updated");
});
