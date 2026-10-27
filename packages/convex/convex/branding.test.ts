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

describe("company branding colors", () => {
  test("normalizes shorthand hex, preserves the logo, and clears back to defaults", async () => {
    const { t, admin } = await boot();
    const storageId = await t.run(async (ctx) => await ctx.storage.store(new Blob(["fake-logo"], { type: "image/png" })));
    await admin.mutation(api.tenants.setLogo, { storageId });
    const logoBefore = (await admin.query(api.authz.getMyAccess, {})).company?.logoUrl;
    expect(logoBefore).toBeTruthy();

    await admin.mutation(api.tenants.updateBranding, {
      name: "Acme Corp",
      brandName: "Acme",
      primaryColor: "#abc",
      accentColor: "1F8A7B",
    });
    const saved = (await admin.query(api.authz.getMyAccess, {})).company;
    expect(saved?.primaryColor).toBe("#aabbcc");
    expect(saved?.accentColor).toBe("#1f8a7b");
    expect(saved?.name).toBe("Acme Corp");
    expect(saved?.logoUrl).toBe(logoBefore);

    await admin.mutation(api.tenants.updateBranding, {
      name: "Acme Corp",
      brandName: "Acme",
      primaryColor: "",
      accentColor: "  ",
    });
    const cleared = (await admin.query(api.authz.getMyAccess, {})).company;
    expect(cleared?.primaryColor).toBe("#143531");
    expect(cleared?.accentColor).toBe("#1f8a7b");
    expect(cleared?.logoUrl).toBe(logoBefore);
  });

  test("rejects non-hex colors and preview returns only that company's brand", async () => {
    const { t, admin } = await boot();
    await expect(
      admin.mutation(api.tenants.updateBranding, {
        name: "Acme Corp",
        brandName: "Acme",
        primaryColor: "teal",
        accentColor: "#1f8a7b",
      }),
    ).rejects.toThrow(/hex/i);
    const access = await admin.query(api.authz.getMyAccess, {});
    const slug = access.company?.slug;
    expect(slug).toBeTruthy();
    const preview = await t.query(api.tenants.previewBySlug, { slug: slug as string });
    expect(preview?.primaryColor).toBe(access.company?.primaryColor);
    await expect(t.query(api.tenants.previewBySlug, { slug: "no-such-company" })).resolves.toBeNull();
  });
});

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
