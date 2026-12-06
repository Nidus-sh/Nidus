/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { afterEach, beforeEach, describe, expect, test } from "vitest";
import { api, internal } from "./_generated/api";
import schema from "./schema";

const modules = import.meta.glob([
  "./**/*.ts",
  "!./**/*.test.ts",
  "!./auth.ts",
  "!./auth.config.ts",
  "!./convex.config.ts",
  "!./http.ts",
  "!./entra.ts",
]);

const OPERATOR = "ops@nidus.example";
const CODE = "test-bootstrap-code-0123456789";
let savedAdmin: string | undefined;

beforeEach(() => {
  savedAdmin = process.env.ITAM_PLATFORM_ADMIN_EMAIL;
  process.env.ITAM_PLATFORM_ADMIN_EMAIL = OPERATOR;
});
afterEach(() => {
  if (savedAdmin === undefined) delete process.env.ITAM_PLATFORM_ADMIN_EMAIL;
  else process.env.ITAM_PLATFORM_ADMIN_EMAIL = savedAdmin;
});

describe("first operator bootstrap", () => {
  test("knowing the admin email is not enough", async () => {
    const t = convexTest(schema, modules);
    await expect(
      t.mutation(api.platform.bootstrap, { email: OPERATOR, displayName: "Mallory", bootstrapCode: "wrong-code-0123456789" }),
    ).rejects.toThrow(/bootstrap code/i);
    delete process.env.ITAM_PLATFORM_BOOTSTRAP_CODE;
    expect((await t.query(api.platform.bootstrapStatus, {})).open).toBe(false);
    await expect(
      t.mutation(api.platform.bootstrap, { email: OPERATOR, displayName: "Mallory", bootstrapCode: CODE }),
    ).rejects.toThrow(/ITAM_PLATFORM_BOOTSTRAP_CODE/);
  });

  test("the first password sign-in needs the same code", async () => {
    const t = convexTest(schema, modules);
    expect((await t.query(api.platform.bootstrapStatus, {})).open).toBe(true);
    await t.mutation(api.platform.bootstrap, { email: OPERATOR, displayName: "Jonathen", bootstrapCode: CODE });
    const material = await t.query(internal.operatorSignIn.signInMaterial, { email: OPERATOR });
    expect(material.kind).toBe("setup");
    expect(material.setupCodeHash).toBeTruthy();
    expect(material.setupCodeHash).not.toContain(CODE);
  });
});
