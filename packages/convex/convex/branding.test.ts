/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { describe, expect, test } from "vitest";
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

const TENANT_A = "11111111-1111-4111-8111-111111111111";
const ADMIN_GROUP = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const ADMIN_OID = "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee";

async function boot() {
  process.env.MICROSOFT_TENANT_ID = TENANT_A;
  process.env.ITAM_BOOTSTRAP_ADMIN_GROUP_ID = ADMIN_GROUP;
  const t = convexTest(schema, modules);
  await t.mutation(api.authz.ensureSystemRoles, {});
  await t.mutation(internal.authz.applyDirectorySync, {
    betterAuthUserId: "ba-admin",
    entraObjectId: ADMIN_OID,
    entraTenantId: TENANT_A,
    displayName: "Ada Admin",
    groupIds: [ADMIN_GROUP],
    source: "graph",
  });
  return { t, admin: t.withIdentity({ subject: "ba-admin" }) };
}

describe("company logo", () => {
  test("removes the logo, deletes the file, and is a no-op without one", async () => {
    const { t, admin } = await boot();
    const storageId = await t.run(async (ctx) => await ctx.storage.store(new Blob(["fake-logo"], { type: "image/png" })));
    await admin.mutation(api.tenants.setLogo, { storageId });
    expect((await admin.query(api.authz.getMyAccess, {})).company?.logoUrl).toBeTruthy();

    await expect(admin.mutation(api.tenants.removeLogo, {})).resolves.toEqual({ logoUrl: null });
    expect((await admin.query(api.authz.getMyAccess, {})).company?.logoUrl).toBeNull();
    await expect(t.run(async (ctx) => await ctx.storage.getUrl(storageId))).resolves.toBeNull();

    await expect(admin.mutation(api.tenants.removeLogo, {})).resolves.toEqual({ logoUrl: null });
    await expect(t.mutation(api.tenants.removeLogo, {})).rejects.toThrow(/sign in/i);
  });
});
