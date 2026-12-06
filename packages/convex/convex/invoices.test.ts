/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { describe, expect, test } from "vitest";
import { api, internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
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
const TENANT_B = "22222222-2222-4222-8222-222222222222";
const CLIENT_B = "33333333-3333-4333-8333-333333333333";
const ADMIN_GROUP = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const VIEWER_GROUP = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
const ADMIN_OID = "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee";
const VIEWER_OID = "12121212-1212-4212-8212-121212121212";
const OTHER_OID = "56565656-5656-4565-8565-565656565656";

async function boot() {
  process.env.MICROSOFT_TENANT_ID = TENANT_A;
  process.env.ITAM_BOOTSTRAP_ADMIN_GROUP_ID = ADMIN_GROUP;
  process.env.ITAM_SIGNUP_ENABLED = "true";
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
  await t.mutation(internal.tenants.provision, {
    name: "Northwind",
    slug: "northwind",
    entraDirectoryId: TENANT_B,
    clientId: CLIENT_B,
    clientSecret: "northwind-secret",
  });
  await t.mutation(internal.authz.applyDirectorySync, {
    betterAuthUserId: "ba-other",
    entraObjectId: OTHER_OID,
    entraTenantId: TENANT_B,
    displayName: "Bea North",
    groupIds: [],
    source: "graph",
  });
  return {
    t,
    admin: t.withIdentity({ subject: "ba-admin" }),
    other: t.withIdentity({ subject: "ba-other" }),
  };
}

type Boot = Awaited<ReturnType<typeof boot>>;

async function makeAsset(client: Boot["admin"], tag: string) {
  const category = await client.mutation(api.categories.create, { name: `Cat ${tag}`, kind: "asset" });
  const created = await client.mutation(api.assets.create, {
    assetTag: tag,
    categoryId: category.categoryId,
    name: `Asset ${tag}`,
    condition: "good",
    status: "in_stock",
    serials: [],
    customFields: [],
  });
  return created.assetId;
}

async function storeFile(t: Boot["t"], bytes: string, type = "application/pdf") {
  return t.run(async (ctx) => ctx.storage.store(new Blob([bytes], { type })));
}

async function invoiceCount(t: Boot["t"]) {
  return t.run(async (ctx) => (await ctx.db.query("invoices").collect()).length);
}

describe("invoices", () => {
  test("stores a file once and links the same bytes or the same number", async () => {
    const { t, admin, other } = await boot();
    const assetId = await makeAsset(admin, "LAP-1");
    const firstId = await storeFile(t, "invoice-bytes-1");
    const created = await admin.mutation(api.invoices.save, {
      storageId: firstId,
      fileName: "acme.pdf",
      contentType: "application/pdf",
      invoiceNumber: "inv-100",
      assetId,
    });
    expect(created.ok).toBe(true);
    if (!created.ok) return;
    expect(created.reused).toBe(false);
    expect(created.linked).toBe(true);
    expect(created.invoiceNumber).toBe("INV-100");
    expect(await invoiceCount(t)).toBe(1);

    const secondId = await storeFile(t, "invoice-bytes-1");
    const again = await admin.mutation(api.invoices.save, {
      storageId: secondId,
      fileName: "copy.pdf",
      contentType: "application/pdf",
      invoiceNumber: "INV-999",
      assetId,
    });
    expect(again).toMatchObject({ ok: true, reused: true, alreadyLinked: true, invoiceId: created.invoiceId, invoiceNumber: "INV-100" });
    expect(await invoiceCount(t)).toBe(1);
    if (secondId !== firstId) {
      expect(await t.run(async (ctx) => ctx.storage.getUrl(secondId))).toBeNull();
    }
    expect(await t.run(async (ctx) => ctx.storage.getUrl(firstId))).toBeTruthy();

    const otherAsset = await makeAsset(admin, "LAP-2");
    const thirdId = await storeFile(t, "different-bytes");
    const byNumber = await admin.mutation(api.invoices.save, {
      storageId: thirdId,
      fileName: "other.pdf",
      contentType: "application/pdf",
      invoiceNumber: "inv-100",
      assetId: otherAsset,
    });
    expect(byNumber).toMatchObject({ ok: true, reused: true, linked: true, invoiceId: created.invoiceId, fileName: "acme.pdf" });
    expect(await invoiceCount(t)).toBe(1);
    if (thirdId !== firstId) {
      expect(await t.run(async (ctx) => ctx.storage.getUrl(thirdId))).toBeNull();
    }

    const listed = await admin.query(api.invoices.listForAsset, { assetId: otherAsset });
    expect(listed.invoices.map((row) => row.invoiceNumber)).toEqual(["INV-100"]);
    const onFirst = await admin.query(api.invoices.listForAsset, { assetId });
    expect(onFirst.invoices).toHaveLength(1);

    const found = await admin.query(api.invoices.search, { query: "acme" });
    expect(found.invoices.map((row) => row.id)).toEqual([created.invoiceId]);
    const byTag = await admin.query(api.invoices.search, { query: "LAP-2" });
    expect(byTag.invoices.map((row) => row.id)).toEqual([created.invoiceId]);

    await admin.mutation(api.invoices.unlink, { invoiceId: created.invoiceId, assetId: otherAsset });
    expect((await admin.query(api.invoices.listForAsset, { assetId: otherAsset })).invoices).toEqual([]);
    expect((await admin.query(api.invoices.search, { query: "INV-100" })).invoices).toHaveLength(1);
    const relinked = await admin.mutation(api.invoices.link, { invoiceId: created.invoiceId, assetId: otherAsset });
    expect(relinked.alreadyLinked).toBe(false);
    const relinkedAgain = await admin.mutation(api.invoices.link, { invoiceId: created.invoiceId, assetId: otherAsset });
    expect(relinkedAgain.alreadyLinked).toBe(true);

    const detail = await admin.query(api.invoices.get, { invoiceId: created.invoiceId });
    expect(detail?.invoiceNumber).toBe("INV-100");
    expect(detail?.fileName).toBe("acme.pdf");
    expect(detail?.assets.map((asset) => asset.assetTag).sort()).toEqual(["LAP-1", "LAP-2"]);
    expect(await other.query(api.invoices.get, { invoiceId: created.invoiceId })).toBeNull();
  });

  test("a file and a number that belong to different invoices are not merged", async () => {
    const { t, admin } = await boot();
    const first = await storeFile(t, "bytes-a");
    const second = await storeFile(t, "bytes-b");
    const a = await admin.mutation(api.invoices.save, {
      storageId: first,
      fileName: "a.pdf",
      contentType: "application/pdf",
      invoiceNumber: "INV-A",
    });
    const b = await admin.mutation(api.invoices.save, {
      storageId: second,
      fileName: "b.pdf",
      contentType: "application/pdf",
      invoiceNumber: "INV-B",
    });
    expect(a.ok && b.ok).toBe(true);
    const clashId = await storeFile(t, "bytes-a");
    const clash = await admin.mutation(api.invoices.save, {
      storageId: clashId,
      fileName: "clash.pdf",
      contentType: "application/pdf",
      invoiceNumber: "INV-B",
    });
    expect(clash.ok).toBe(false);
    expect(await invoiceCount(t)).toBe(2);
    if (clashId !== first) {
      expect(await t.run(async (ctx) => ctx.storage.getUrl(clashId))).toBeNull();
    }
  });

  test("another company cannot see or attach this invoice, and a viewer cannot upload", async () => {
    const { t, admin, other } = await boot();
    const assetId = await makeAsset(admin, "LAP-3");
    const storageId = await storeFile(t, "private-invoice");
    const saved = await admin.mutation(api.invoices.save, {
      storageId,
      fileName: "private.pdf",
      contentType: "application/pdf",
      invoiceNumber: "INV-PRIVATE",
      assetId,
    });
    if (!saved.ok) {
      throw new Error(saved.message);
    }
    await expect(other.query(api.invoices.listForAsset, { assetId })).rejects.toThrow(/not found/i);
    await expect(other.mutation(api.invoices.link, { invoiceId: saved.invoiceId, assetId })).rejects.toThrow(/not found/i);
    expect((await other.query(api.invoices.search, { query: "INV-PRIVATE" })).invoices).toEqual([]);
    const otherCopy = await storeFile(t, "private-invoice");
    const theirs = await other.mutation(api.invoices.save, {
      storageId: otherCopy,
      fileName: "private.pdf",
      contentType: "application/pdf",
      invoiceNumber: "INV-PRIVATE",
    });
    expect(theirs.ok).toBe(true);
    if (theirs.ok) {
      expect(theirs.invoiceId).not.toBe(saved.invoiceId);
    }
    expect(await t.run(async (ctx) => ctx.storage.getUrl(storageId))).toBeTruthy();

    await admin.mutation(api.authz.upsertGroupMapping, { entraGroupObjectId: VIEWER_GROUP, roleKey: "viewer" });
    await t.mutation(internal.authz.applyDirectorySync, {
      betterAuthUserId: "ba-viewer",
      entraObjectId: VIEWER_OID,
      entraTenantId: TENANT_A,
      displayName: "Vera",
      groupIds: [VIEWER_GROUP],
      source: "graph",
    });
    const viewer = t.withIdentity({ subject: "ba-viewer" });
    const blocked = await storeFile(t, "viewer-upload");
    await expect(
      viewer.mutation(api.invoices.save, {
        storageId: blocked,
        fileName: "nope.pdf",
        contentType: "application/pdf",
      }),
    ).rejects.toThrow(/Missing permission/);
    expect((await viewer.query(api.invoices.search, { query: "private" })).invoices.map((row) => row.fileName)).toEqual(["private.pdf"]);
  });

  test("deleting an asset drops the link and keeps the invoice file", async () => {
    const { t, admin } = await boot();
    const access = await admin.query(api.authz.getMyAccess, {});
    const tenantId = access.company?.id as Id<"tenants">;
    await t.run(async (ctx) => {
      await ctx.db.insert("platformTenetOverrides", {
        tenantId,
        settingsJson: JSON.stringify({ catalog: { softArchiveOnly: false } }),
        updatedAt: Date.now(),
      });
    });
    const assetId = await makeAsset(admin, "LAP-4");
    const storageId = await storeFile(t, "kept-file");
    const saved = await admin.mutation(api.invoices.save, {
      storageId,
      fileName: "kept.pdf",
      contentType: "application/pdf",
      invoiceNumber: "INV-KEEP",
      assetId,
    });
    if (!saved.ok) throw new Error(saved.message);
    await admin.mutation(api.assets.purge, { assetId });
    expect(await invoiceCount(t)).toBe(1);
    expect(await t.run(async (ctx) => (await ctx.db.query("invoiceAssetLinks").collect()).length)).toBe(0);
    expect(await t.run(async (ctx) => ctx.storage.getUrl(storageId))).toBeTruthy();
    const found = await admin.query(api.invoices.search, { query: "INV-KEEP" });
    expect(found.invoices[0]?.assets).toEqual([]);
  });

  test("one invoice links to many assets and stock items", async () => {
    const { t, admin, other } = await boot();
    const first = await makeAsset(admin, "LAP-A");
    const second = await makeAsset(admin, "LAP-B");
    const cable1 = await admin.mutation(api.stock.create, { sku: "CABLE-1", name: "Cable one" });
    const cable2 = await admin.mutation(api.stock.create, { sku: "CABLE-2", name: "Cable two" });
    const storageId = await storeFile(t, "multi-invoice");
    const saved = await admin.mutation(api.invoices.save, {
      storageId,
      fileName: "multi.pdf",
      contentType: "application/pdf",
      invoiceNumber: "INV-MULTI",
      assetId: first,
    });
    if (!saved.ok) throw new Error(saved.message);
    await admin.mutation(api.invoices.link, { invoiceId: saved.invoiceId, assetId: second });
    await admin.mutation(api.invoices.link, { invoiceId: saved.invoiceId, stockItemId: cable1.stockItemId });
    const secondStock = await admin.mutation(api.invoices.link, {
      invoiceId: saved.invoiceId,
      stockItemId: cable2.stockItemId,
    });
    expect(secondStock).toMatchObject({ stockItemId: cable2.stockItemId, assetId: null, alreadyLinked: false });
    expect(await invoiceCount(t)).toBe(1);

    const bySku = await admin.query(api.invoices.search, { query: "CABLE-1" });
    expect(bySku.invoices.map((row) => row.id)).toEqual([saved.invoiceId]);
    expect(bySku.invoices[0]?.assets.map((row) => row.assetTag).sort()).toEqual(["LAP-A", "LAP-B"]);
    expect(bySku.invoices[0]?.stock.map((row) => row.sku).sort()).toEqual(["CABLE-1", "CABLE-2"]);

    const forStock = await admin.query(api.invoices.listForStock, { stockItemId: cable1.stockItemId });
    expect(forStock.invoices.map((row) => row.invoiceNumber)).toEqual(["INV-MULTI"]);

    await admin.mutation(api.invoices.unlink, { invoiceId: saved.invoiceId, stockItemId: cable1.stockItemId });
    expect((await admin.query(api.invoices.listForStock, { stockItemId: cable1.stockItemId })).invoices).toEqual([]);
    expect((await admin.query(api.invoices.listForStock, { stockItemId: cable2.stockItemId })).invoices).toHaveLength(1);
    expect(await t.run(async (ctx) => ctx.storage.getUrl(storageId))).toBeTruthy();

    await admin.mutation(api.stock.archive, { stockItemId: cable2.stockItemId });
    const afterArchive = await admin.query(api.invoices.search, { query: "INV-MULTI" });
    expect(afterArchive.invoices[0]?.stock.map((row) => row.sku)).toEqual(["CABLE-2"]);

    const bothId = await storeFile(t, "both-targets");
    const both = await admin.mutation(api.invoices.save, {
      storageId: bothId,
      fileName: "both.pdf",
      contentType: "application/pdf",
      assetId: first,
      stockItemId: cable1.stockItemId,
    });
    expect(both).toMatchObject({ ok: false });
    if (bothId !== storageId) {
      expect(await t.run(async (ctx) => ctx.storage.getUrl(bothId))).toBeNull();
    }

    const againId = await storeFile(t, "stock-upload-bytes");
    const reused = await admin.mutation(api.invoices.save, {
      storageId: againId,
      fileName: "again.pdf",
      contentType: "application/pdf",
      invoiceNumber: "inv-multi",
      stockItemId: cable1.stockItemId,
    });
    expect(reused).toMatchObject({ ok: true, reused: true, linked: true, invoiceId: saved.invoiceId });
    expect((await admin.query(api.invoices.listForStock, { stockItemId: cable1.stockItemId })).invoices).toHaveLength(1);

    await expect(
      other.mutation(api.invoices.link, { invoiceId: saved.invoiceId, stockItemId: cable1.stockItemId }),
    ).rejects.toThrow(/not found/i);
    await expect(other.query(api.invoices.listForStock, { stockItemId: cable2.stockItemId })).rejects.toThrow(/not found/i);
    await expect(admin.mutation(api.invoices.link, { invoiceId: saved.invoiceId })).rejects.toThrow(/asset or a stock item/i);
  });

  test("rejects a file that is not a pdf or image", async () => {
    const { t, admin } = await boot();
    const storageId = await storeFile(t, "not-an-invoice", "text/plain");
    const saved = await admin.mutation(api.invoices.save, {
      storageId,
      fileName: "notes.txt",
      contentType: "text/plain",
    });
    expect(saved.ok).toBe(false);
    expect(await invoiceCount(t)).toBe(0);
    expect(await t.run(async (ctx) => ctx.storage.getUrl(storageId))).toBeNull();
  });

  test("renames the file and changes or clears the number, keeping the extension", async () => {
    const { t, admin, other } = await boot();
    const first = await admin.mutation(api.invoices.save, {
      storageId: await storeFile(t, "rename-a"),
      fileName: "scan001.pdf",
      contentType: "application/pdf",
      invoiceNumber: "A-1",
    });
    const second = await admin.mutation(api.invoices.save, {
      storageId: await storeFile(t, "rename-b"),
      fileName: "scan002.pdf",
      contentType: "application/pdf",
      invoiceNumber: "B-2",
    });
    if (!first.ok || !second.ok) throw new Error("saves expected");

    const renamed = await admin.mutation(api.invoices.update, {
      invoiceId: first.invoiceId,
      fileName: "  Dell order  ",
      invoiceNumber: "a-100",
    });
    expect(renamed).toMatchObject({ fileName: "Dell order.pdf", invoiceNumber: "A-100" });
    const found = await admin.query(api.invoices.search, { query: "dell" });
    expect(JSON.stringify(found)).toContain("Dell order.pdf");

    await expect(
      admin.mutation(api.invoices.update, { invoiceId: first.invoiceId, fileName: "x.pdf", invoiceNumber: "B-2" }),
    ).rejects.toThrow(/already on file/);
    await expect(
      admin.mutation(api.invoices.update, { invoiceId: first.invoiceId, fileName: "   ", invoiceNumber: null }),
    ).rejects.toThrow(/file name is required/);

    const cleared = await admin.mutation(api.invoices.update, {
      invoiceId: first.invoiceId,
      fileName: "Dell order.PDF",
      invoiceNumber: null,
    });
    expect(cleared).toMatchObject({ fileName: "Dell order.PDF", invoiceNumber: null });
    // The cleared number is free again.
    await admin.mutation(api.invoices.update, { invoiceId: second.invoiceId, fileName: "scan002.pdf", invoiceNumber: "A-100" });

    await expect(
      other.mutation(api.invoices.update, { invoiceId: first.invoiceId, fileName: "mine.pdf", invoiceNumber: null }),
    ).rejects.toThrow();
    const audit = await t.run(async (ctx) => (await ctx.db.query("auditEvents").collect()).filter((e) => e.action === "catalog.invoice_renamed"));
    expect(audit.length).toBe(3);
  });

  test("replaces the file, keeps links and details, and drops the old file and unapplied reads", async () => {
    const { t, admin } = await boot();
    const assetId = await makeAsset(admin, "LAP-9");
    const oldId = await storeFile(t, "old-file");
    const saved = await admin.mutation(api.invoices.save, {
      storageId: oldId,
      fileName: "blurry.pdf",
      contentType: "application/pdf",
      invoiceNumber: "R-1",
      assetId,
    });
    if (!saved.ok) throw new Error("save expected");
    await admin.mutation(api.invoices.setDetails, {
      invoiceId: saved.invoiceId,
      amountMinor: 129900,
      currency: "USD",
      invoiceDate: Date.UTC(2026, 9, 1),
      vendor: "Dell",
    });
    const other = await admin.mutation(api.invoices.save, {
      storageId: await storeFile(t, "someone-else"),
      fileName: "other.pdf",
      contentType: "application/pdf",
    });
    if (!other.ok) throw new Error("save expected");
    await t.run(async (ctx) => {
      const invoice = (await ctx.db.get(saved.invoiceId))!;
      const user = (await ctx.db.query("users").first())!;
      for (const status of ["ready", "applied"] as const) {
        await ctx.db.insert("invoiceExtractions", {
          tenantId: invoice.tenantId,
          invoiceId: invoice._id,
          status,
          requestedByUserId: user._id,
          createdAt: Date.now(),
          updatedAt: Date.now(),
        });
      }
    });

    // Same bytes as another invoice: refused, upload discarded.
    const dupId = await storeFile(t, "someone-else");
    const dup = await admin.mutation(api.invoices.replaceFile, {
      invoiceId: saved.invoiceId,
      storageId: dupId,
      fileName: "x.pdf",
      contentType: "application/pdf",
    });
    expect(dup).toMatchObject({ ok: false, message: expect.stringContaining("other.pdf") });

    const newId = await storeFile(t, "sharp-file", "image/png");
    const replaced = await admin.mutation(api.invoices.replaceFile, {
      invoiceId: saved.invoiceId,
      storageId: newId,
      fileName: "sharp",
      contentType: "image/png",
    });
    expect(replaced).toMatchObject({ ok: true, fileName: "sharp.png" });
    const invoice = await admin.query(api.invoices.get, { invoiceId: saved.invoiceId });
    expect(invoice).toMatchObject({
      invoiceNumber: "R-1",
      fileName: "sharp.png",
      contentType: "image/png",
      amountMinor: 129900,
      vendor: "Dell",
    });
    expect(invoice?.assets.map((row) => row.id)).toEqual([assetId]);
    expect(await t.run(async (ctx) => ctx.storage.getUrl(oldId))).toBeNull();
    const reads = await t.run(async (ctx) => await ctx.db.query("invoiceExtractions").collect());
    expect(reads.map((row) => row.status)).toEqual(["applied"]);
    expect(await invoiceCount(t)).toBe(2);

    const same = await admin.mutation(api.invoices.replaceFile, {
      invoiceId: saved.invoiceId,
      storageId: await storeFile(t, "sharp-file", "image/png"),
      fileName: "again.png",
      contentType: "image/png",
    });
    expect(same).toMatchObject({ ok: false, message: expect.stringContaining("same file") });
  });
});
