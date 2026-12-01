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
    expect(cleared?.primaryColor).toBe("#18181b");
    expect(cleared?.accentColor).toBe("#f59e0b");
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

describe("company logo background", () => {
  test("defaults to transparent, normalizes hex, clears, and audits", async () => {
    const { t, admin } = await boot();
    const storageId = await t.run(async (ctx) => await ctx.storage.store(new Blob(["fake-logo"], { type: "image/png" })));
    await admin.mutation(api.tenants.setLogo, { storageId });
    const before = (await admin.query(api.authz.getMyAccess, {})).company;
    expect(before?.logoBackgroundColor).toBeNull();

    await expect(admin.mutation(api.tenants.setLogoBackground, { color: "#FFF" })).resolves.toEqual({
      logoBackgroundColor: "#ffffff",
    });
    const saved = (await admin.query(api.authz.getMyAccess, {})).company;
    expect(saved?.logoBackgroundColor).toBe("#ffffff");
    expect(saved?.logoUrl).toBe(before?.logoUrl);
    const preview = await t.query(api.tenants.previewBySlug, { slug: saved?.slug as string });
    expect(preview?.logoBackgroundColor).toBe("#ffffff");

    // Saving colors and names leaves the logo background alone.
    await admin.mutation(api.tenants.updateBranding, {
      name: "Acme Corp",
      brandName: "Acme",
      primaryColor: "#143531",
      accentColor: "#1d6fb8",
    });
    expect((await admin.query(api.authz.getMyAccess, {})).company?.logoBackgroundColor).toBe("#ffffff");

    await admin.mutation(api.tenants.setLogoBackground, { color: "#1D6FB8" });
    await admin.mutation(api.tenants.setLogoBackground, { color: null });
    expect((await admin.query(api.authz.getMyAccess, {})).company?.logoBackgroundColor).toBeNull();
    await admin.mutation(api.tenants.setLogoBackground, { color: "  " });

    const audits = await t.run(async (ctx) =>
      (await ctx.db.query("auditEvents").collect()).filter((row) => row.action === "admin.logo_background_updated"),
    );
    expect(audits.map((row) => JSON.parse(row.afterJson ?? "{}").logoBackgroundColor)).toEqual([
      "#ffffff",
      "#1d6fb8",
      null,
    ]);
    expect(JSON.parse(audits[1].beforeJson ?? "{}").logoBackgroundColor).toBe("#ffffff");
  });

  test("rejects anything but #rgb or #rrggbb and requires an admin", async () => {
    const { t, admin } = await boot();
    for (const bad of ["white", "ffffff", "#ffff", "#gggggg", "#ffffff00", "rgb(0,0,0)", "url(x)"]) {
      await expect(admin.mutation(api.tenants.setLogoBackground, { color: bad })).rejects.toThrow(/hex/i);
    }
    expect((await admin.query(api.authz.getMyAccess, {})).company?.logoBackgroundColor).toBeNull();
    await expect(t.mutation(api.tenants.setLogoBackground, { color: "#ffffff" })).rejects.toThrow(/sign in/i);
  });
});

describe("legacy default color migration", () => {
  test("moves only companies still on both old teal defaults, and is idempotent", async () => {
    const t = convexTest(schema, modules);
    const now = Date.now();
    const insert = (slug: string, primaryColor: string, accentColor: string) =>
      t.run(async (ctx) =>
        ctx.db.insert("tenants", {
          slug, name: slug, brandName: slug, status: "active", primaryColor, accentColor, createdAt: now, updatedAt: now,
        }),
      );
    const untouched = await insert("old-default", "#143531", "#1F8A7B");
    const halfCustom = await insert("half-custom", "#143531", "#1d6fb8");
    const custom = await insert("custom", "#5b2333", "#be3455");

    const dry = await t.mutation(internal.tenants.migrateLegacyDefaultColors, { dryRun: true });
    expect(dry).toEqual({ migrated: ["old-default"], dryRun: true, nextCursor: null });
    expect((await t.run((ctx) => ctx.db.get(untouched)))?.primaryColor).toBe("#143531");

    await expect(t.mutation(internal.tenants.migrateLegacyDefaultColors, {})).resolves.toEqual({
      migrated: ["old-default"],
      dryRun: false,
      nextCursor: null,
    });
    const after = await t.run(async (ctx) => ({
      untouched: await ctx.db.get(untouched),
      halfCustom: await ctx.db.get(halfCustom),
      custom: await ctx.db.get(custom),
      audits: (await ctx.db.query("auditEvents").collect()).filter((row) => row.action === "admin.branding_default_migrated"),
    }));
    expect([after.untouched?.primaryColor, after.untouched?.accentColor]).toEqual(["#18181b", "#f59e0b"]);
    expect([after.halfCustom?.primaryColor, after.halfCustom?.accentColor]).toEqual(["#143531", "#1d6fb8"]);
    expect([after.custom?.primaryColor, after.custom?.accentColor]).toEqual(["#5b2333", "#be3455"]);
    expect(after.audits).toHaveLength(1);

    await expect(t.mutation(internal.tenants.migrateLegacyDefaultColors, {})).resolves.toEqual({ migrated: [], dryRun: false, nextCursor: null });
  });
});
