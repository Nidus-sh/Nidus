import { describe, expect, test } from "vitest";
import { microsoftAccountFix } from "./authMigrations";

describe("Microsoft account id migration", () => {
  test("a 1.6 account keyed by the pairwise sub is rewritten to the oid", () => {
    expect(microsoftAccountFix("pairwise-sub-from-1-6", "11111111-2222-3333-4444-555555555555")).toBe("update");
  });

  test("an account already keyed by the oid is left alone, so re-runs are safe", () => {
    const oid = "11111111-2222-3333-4444-555555555555";
    expect(microsoftAccountFix(oid, oid)).toBe("already");
  });
});
