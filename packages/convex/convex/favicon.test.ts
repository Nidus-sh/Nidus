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

const store = (t: Awaited<ReturnType<typeof boot>>["t"], body: BlobPart, type: string) =>
  t.run(async (ctx) => await ctx.storage.store(new Blob([body], { type })));

describe("company favicon", () => {
  test("accepts PNG, SVG and ICO, replaces the old file, and audits", async () => {
    const { t, admin } = await boot();
    const before = (await admin.query(api.authz.getMyAccess, {})).company;
    expect(before?.faviconUrl).toBeNull();
    expect(before?.faviconBackgroundColor).toBeNull();
    expect(before?.faviconUseLogo).toBe(true);

    const png = await store(t, "fake-png", "image/png");
    const first = await admin.mutation(api.tenants.setFavicon, { storageId: png });
    expect(first.ok).toBe(true);
    expect((await admin.query(api.authz.getMyAccess, {})).company?.faviconUrl).toBeTruthy();

    const svg = await store(t, "<svg xmlns='http://www.w3.org/2000/svg'/>", "image/svg+xml");
    expect((await admin.mutation(api.tenants.setFavicon, { storageId: svg })).ok).toBe(true);
    // The replaced PNG is deleted.
    await expect(t.run(async (ctx) => await ctx.storage.getUrl(png))).resolves.toBeNull();

    for (const type of ["image/x-icon", "image/vnd.microsoft.icon"]) {
      const ico = await store(t, "fake-ico", type);
      expect((await admin.mutation(api.tenants.setFavicon, { storageId: ico })).ok).toBe(true);
    }

    const audits = await t.run(async (ctx) =>
      (await ctx.db.query("auditEvents").collect()).filter((row) => row.action === "admin.favicon_updated"),
    );
    expect(audits.map((row) => JSON.parse(row.afterJson ?? "{}").contentType)).toEqual([
      "image/png",
      "image/svg+xml",
      "image/x-icon",
      "image/vnd.microsoft.icon",
    ]);
  });

  test("rejects other types and oversized files, deletes them, and keeps the current favicon", async () => {
    const { t, admin } = await boot();
    const good = await store(t, "fake-png", "image/png");
    await admin.mutation(api.tenants.setFavicon, { storageId: good });
    const current = (await admin.query(api.authz.getMyAccess, {})).company?.faviconUrl;

    for (const type of ["image/jpeg", "image/gif", "text/html", "application/octet-stream", ""]) {
      const bad = await store(t, "nope", type);
      const result = await admin.mutation(api.tenants.setFavicon, { storageId: bad });
      expect(result).toEqual({ ok: false, message: "Favicon must be a PNG, SVG, or ICO file." });
      await expect(t.run(async (ctx) => await ctx.storage.getUrl(bad))).resolves.toBeNull();
    }
    const huge = await store(t, new Uint8Array(256 * 1024 + 1), "image/png");
    await expect(admin.mutation(api.tenants.setFavicon, { storageId: huge })).resolves.toEqual({
      ok: false,
      message: "Favicon must be 256 KB or smaller.",
    });
    await expect(t.run(async (ctx) => await ctx.storage.getUrl(huge))).resolves.toBeNull();
    const exact = await store(t, new Uint8Array(256 * 1024), "image/png");
    expect((await admin.mutation(api.tenants.setFavicon, { storageId: exact })).ok).toBe(true);

    expect(current).toBeTruthy();
    await expect(t.mutation(api.tenants.setFavicon, { storageId: good })).rejects.toThrow(/sign in/i);
  });

  test("removes the favicon and is a no-op without one", async () => {
    const { t, admin } = await boot();
    const png = await store(t, "fake-png", "image/png");
    await admin.mutation(api.tenants.setFavicon, { storageId: png });
    await expect(admin.mutation(api.tenants.removeFavicon, {})).resolves.toEqual({ faviconUrl: null });
    expect((await admin.query(api.authz.getMyAccess, {})).company?.faviconUrl).toBeNull();
    await expect(t.run(async (ctx) => await ctx.storage.getUrl(png))).resolves.toBeNull();
    await expect(admin.mutation(api.tenants.removeFavicon, {})).resolves.toEqual({ faviconUrl: null });
    const removed = await t.run(async (ctx) =>
      (await ctx.db.query("auditEvents").collect()).filter((row) => row.action === "admin.favicon_removed"),
    );
    expect(removed).toHaveLength(1);
    await expect(t.mutation(api.tenants.removeFavicon, {})).rejects.toThrow(/sign in/i);
  });

  test("options normalize the background, toggle the logo fallback, validate, and audit", async () => {
    const { t, admin } = await boot();
    await expect(
      admin.mutation(api.tenants.setFaviconOptions, { backgroundColor: "#FFF", useLogo: false }),
    ).resolves.toEqual({ faviconBackgroundColor: "#ffffff", faviconUseLogo: false });
    const saved = (await admin.query(api.authz.getMyAccess, {})).company;
    expect(saved?.faviconBackgroundColor).toBe("#ffffff");
    expect(saved?.faviconUseLogo).toBe(false);
    // Unchanged options do not write another audit row.
    await admin.mutation(api.tenants.setFaviconOptions, { backgroundColor: "#ffffff", useLogo: false });
    await admin.mutation(api.tenants.setFaviconOptions, { backgroundColor: "  ", useLogo: true });
    expect((await admin.query(api.authz.getMyAccess, {})).company?.faviconBackgroundColor).toBeNull();
    for (const bad of ["white", "#ffff", "url(x)"]) {
      await expect(
        admin.mutation(api.tenants.setFaviconOptions, { backgroundColor: bad, useLogo: true }),
      ).rejects.toThrow(/Favicon background must be a hex/);
    }
    const audits = await t.run(async (ctx) =>
      (await ctx.db.query("auditEvents").collect()).filter((row) => row.action === "admin.favicon_options_updated"),
    );
    expect(audits).toHaveLength(2);
    expect(JSON.parse(audits[1].beforeJson ?? "{}")).toEqual({ faviconBackgroundColor: "#ffffff", faviconUseLogo: false });
    expect(JSON.parse(audits[1].afterJson ?? "{}")).toEqual({ faviconBackgroundColor: null, faviconUseLogo: true });
    // The logo background is a separate setting.
    expect((await admin.query(api.authz.getMyAccess, {})).company?.logoBackgroundColor).toBeNull();
    await expect(
      t.mutation(api.tenants.setFaviconOptions, { backgroundColor: null, useLogo: true }),
    ).rejects.toThrow(/sign in/i);
  });

  test("iconBySlug serves the favicon, then the logo, then nothing", async () => {
    const { t, admin } = await boot();
    const slug = (await admin.query(api.authz.getMyAccess, {})).company?.slug as string;
    await expect(t.query(api.tenants.iconBySlug, { slug })).resolves.toBeNull();
    await expect(t.query(api.tenants.iconBySlug, { slug: "no-such-company" })).resolves.toBeNull();

    const logo = await store(t, "fake-logo", "image/png");
    await admin.mutation(api.tenants.setLogo, { storageId: logo });
    const fromLogo = await t.query(api.tenants.iconBySlug, { slug });
    expect(fromLogo?.source).toBe("logo");
    expect(fromLogo?.contentType).toBe("image/png");

    await admin.mutation(api.tenants.setFaviconOptions, { backgroundColor: "#112233", useLogo: false });
    await expect(t.query(api.tenants.iconBySlug, { slug })).resolves.toBeNull();

    const svg = await store(t, "<svg xmlns='http://www.w3.org/2000/svg'/>", "image/svg+xml");
    await admin.mutation(api.tenants.setFavicon, { storageId: svg });
    const fromFavicon = await t.query(api.tenants.iconBySlug, { slug });
    expect(fromFavicon).toMatchObject({ source: "favicon", contentType: "image/svg+xml", backgroundColor: "#112233" });
    expect(fromFavicon?.url).toBe((await admin.query(api.authz.getMyAccess, {})).company?.faviconUrl);

    // A suspended company has no public icon.
    await t.run(async (ctx) => {
      const company = await ctx.db.query("tenants").withIndex("by_slug", (q) => q.eq("slug", slug)).unique();
      await ctx.db.patch(company!._id, { status: "suspended" });
    });
    await expect(t.query(api.tenants.iconBySlug, { slug })).resolves.toBeNull();
  });
});
