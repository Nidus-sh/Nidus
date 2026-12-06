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

async function syncRole(
  t: Awaited<ReturnType<typeof boot>>["t"],
  args: {
    betterAuthUserId: string;
    entraObjectId: string;
    groupIds: string[];
    displayName: string;
  },
) {
  await t.mutation(internal.authz.applyDirectorySync, {
    ...args,
    entraTenantId: TENANT_A,
    source: "graph",
  });
  return t.withIdentity({ subject: args.betterAuthUserId });
}

type Boot = Awaited<ReturnType<typeof boot>>;
type Client = Boot["admin"];

async function makeAsset(client: Client, tag: string) {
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

async function addAttachment(
  t: Boot["t"],
  client: Client,
  assetId: Id<"assets">,
  fileName: string,
  kind: "photo" | "document" = "photo",
) {
  const storageId = await t.run(async (ctx) =>
    ctx.storage.store(new Blob([fileName], { type: kind === "photo" ? "image/jpeg" : "application/pdf" })),
  );
  const { attachmentId } = await client.mutation(api.attachments.record, {
    ownerTable: "assets",
    assetId,
    storageId,
    kind,
    fileName,
    contentType: kind === "photo" ? "image/jpeg" : "application/pdf",
  });
  return attachmentId;
}

describe("asset photo preview", () => {
  test("defaults to the newest photo and follows the chosen one", async () => {
    const { t, admin } = await boot();
    const assetId = await makeAsset(admin, "CAM-1");
    const first = await addAttachment(t, admin, assetId, "first.jpg");
    const second = await addAttachment(t, admin, assetId, "second.jpg");

    let listed = await admin.query(api.attachments.listForOwner, { ownerTable: "assets", assetId });
    expect(listed.attachments.map((row) => row.fileName)).toEqual(["second.jpg", "first.jpg"]);
    expect(listed.previewAttachmentId).toBe(second);
    expect(listed.attachments.filter((row) => row.isPreview).map((row) => row.id)).toEqual([second]);
    expect((await admin.query(api.assets.get, { assetId })).previewPhotoUrl).toBeTruthy();

    await admin.mutation(api.attachments.setPreview, { assetId, attachmentId: first });
    listed = await admin.query(api.attachments.listForOwner, { ownerTable: "assets", assetId });
    expect(listed.previewAttachmentId).toBe(first);
    expect(listed.attachments.find((row) => row.isPreview)?.fileName).toBe("first.jpg");

    const audits = await t.run(async (ctx) =>
      (await ctx.db.query("auditEvents").collect()).filter(
        (event) => event.action === "catalog.attachment_preview_set",
      ),
    );
    expect(audits).toHaveLength(1);
    expect(audits[0].entityId).toBe(assetId);
  });

  test("an asset with no photos has no preview", async () => {
    const { admin } = await boot();
    const assetId = await makeAsset(admin, "CAM-2");
    const listed = await admin.query(api.attachments.listForOwner, { ownerTable: "assets", assetId });
    expect(listed.attachments).toEqual([]);
    expect(listed.previewAttachmentId).toBeNull();
    expect((await admin.query(api.assets.get, { assetId })).previewPhotoUrl).toBeNull();
  });

  test("a viewer cannot set the preview", async () => {
    const { t, admin } = await boot();
    await admin.mutation(api.authz.upsertGroupMapping, {
      entraGroupObjectId: VIEWER_GROUP,
      roleKey: "viewer",
    });
    const viewer = await syncRole(t, {
      betterAuthUserId: "ba-viewer",
      entraObjectId: VIEWER_OID,
      displayName: "Vera",
      groupIds: [VIEWER_GROUP],
    });
    const assetId = await makeAsset(admin, "CAM-3");
    const photo = await addAttachment(t, admin, assetId, "a.jpg");
    await expect(viewer.mutation(api.attachments.setPreview, { assetId, attachmentId: photo })).rejects.toThrow(
      /Missing permission/,
    );
    // Viewers can still see the gallery.
    const listed = await viewer.query(api.attachments.listForOwner, { ownerTable: "assets", assetId });
    expect(listed.attachments).toHaveLength(1);
  });

  test("another company cannot read or set this asset's preview", async () => {
    const { t, admin, other } = await boot();
    const assetId = await makeAsset(admin, "CAM-4");
    const photo = await addAttachment(t, admin, assetId, "a.jpg");
    const otherAsset = await makeAsset(other, "CAM-4");
    const otherPhoto = await addAttachment(t, other, otherAsset, "b.jpg");

    await expect(other.mutation(api.attachments.setPreview, { assetId, attachmentId: photo })).rejects.toThrow(
      /not found/i,
    );
    await expect(
      other.mutation(api.attachments.setPreview, { assetId: otherAsset, attachmentId: photo }),
    ).rejects.toThrow(/not found/i);
    await expect(
      admin.mutation(api.attachments.setPreview, { assetId, attachmentId: otherPhoto }),
    ).rejects.toThrow(/not found/i);
    await expect(other.query(api.attachments.listForOwner, { ownerTable: "assets", assetId })).rejects.toThrow(
      /not found/i,
    );
  });

  test("rejects a photo from another asset and a non-photo attachment", async () => {
    const { t, admin } = await boot();
    const assetId = await makeAsset(admin, "CAM-5");
    const otherAssetId = await makeAsset(admin, "CAM-6");
    const ownPhoto = await addAttachment(t, admin, assetId, "own.jpg");
    const foreignPhoto = await addAttachment(t, admin, otherAssetId, "foreign.jpg");
    const document = await addAttachment(t, admin, assetId, "manual.pdf", "document");

    await expect(
      admin.mutation(api.attachments.setPreview, { assetId, attachmentId: foreignPhoto }),
    ).rejects.toThrow(/different record/);
    await expect(admin.mutation(api.attachments.setPreview, { assetId, attachmentId: document })).rejects.toThrow(
      /Only a photo/,
    );

    const listed = await admin.query(api.attachments.listForOwner, { ownerTable: "assets", assetId });
    expect(listed.previewAttachmentId).toBe(ownPhoto);
    expect(listed.attachments.find((row) => row.id === document)?.isPreview).toBe(false);
  });

  test("record rejects a photo that is not an image", async () => {
    const { t, admin } = await boot();
    const assetId = await makeAsset(admin, "CAM-7");
    const storageId = await t.run(async (ctx) => ctx.storage.store(new Blob(["x"], { type: "text/plain" })));
    await expect(
      admin.mutation(api.attachments.record, {
        ownerTable: "assets",
        assetId,
        storageId,
        kind: "photo",
        fileName: "notes.txt",
        contentType: "text/plain",
      }),
    ).rejects.toThrow(/Photos must be images/);
  });
});

describe("removing asset photos", () => {
  test("removes a photo and its file; the preview falls back to the newest left", async () => {
    const { t, admin } = await boot();
    const assetId = await makeAsset(admin, "DEL-1");
    const first = await addAttachment(t, admin, assetId, "first.jpg");
    const second = await addAttachment(t, admin, assetId, "second.jpg");
    await admin.mutation(api.attachments.setPreview, { assetId, attachmentId: second });
    const storageId = await t.run(async (ctx) => (await ctx.db.get(second))?.storageId);

    await admin.mutation(api.attachments.remove, { assetId, attachmentId: second });

    const listed = await admin.query(api.attachments.listForOwner, { ownerTable: "assets", assetId });
    expect(listed.attachments.map((row) => row.id)).toEqual([first]);
    expect(listed.previewAttachmentId).toBe(first);
    await t.run(async (ctx) => {
      expect((await ctx.db.get(assetId))?.previewAttachmentId).toBeUndefined();
      expect(await ctx.db.system.get(storageId!)).toBeNull();
      const audits = (await ctx.db.query("auditEvents").collect()).filter(
        (event) => event.action === "catalog.attachment_removed",
      );
      expect(audits).toHaveLength(1);
      expect(JSON.parse(audits[0].beforeJson ?? "{}")).toMatchObject({ fileName: "second.jpg", wasPreview: true });
    });

    await admin.mutation(api.attachments.remove, { assetId, attachmentId: first });
    const empty = await admin.query(api.attachments.listForOwner, { ownerTable: "assets", assetId });
    expect(empty.attachments).toEqual([]);
    expect((await admin.query(api.assets.get, { assetId })).previewPhotoUrl).toBeNull();
  });

  test("a viewer cannot remove a photo", async () => {
    const { t, admin } = await boot();
    await admin.mutation(api.authz.upsertGroupMapping, { entraGroupObjectId: VIEWER_GROUP, roleKey: "viewer" });
    const viewer = await syncRole(t, {
      betterAuthUserId: "ba-viewer",
      entraObjectId: VIEWER_OID,
      displayName: "Vera",
      groupIds: [VIEWER_GROUP],
    });
    const assetId = await makeAsset(admin, "DEL-2");
    const photo = await addAttachment(t, admin, assetId, "a.jpg");
    await expect(viewer.mutation(api.attachments.remove, { assetId, attachmentId: photo })).rejects.toThrow(
      /Missing permission/,
    );
    expect((await admin.query(api.attachments.listForOwner, { ownerTable: "assets", assetId })).attachments).toHaveLength(1);
  });

  test("cannot remove another company's photo or a photo through a different asset", async () => {
    const { t, admin, other } = await boot();
    const assetId = await makeAsset(admin, "DEL-3");
    const otherAssetId = await makeAsset(admin, "DEL-4");
    const photo = await addAttachment(t, admin, assetId, "a.jpg");
    const foreignAsset = await makeAsset(other, "DEL-3");

    await expect(other.mutation(api.attachments.remove, { assetId, attachmentId: photo })).rejects.toThrow(/not found/i);
    await expect(
      other.mutation(api.attachments.remove, { assetId: foreignAsset, attachmentId: photo }),
    ).rejects.toThrow(/not found/i);
    await expect(
      admin.mutation(api.attachments.remove, { assetId: otherAssetId, attachmentId: photo }),
    ).rejects.toThrow(/different record/);
    expect((await admin.query(api.attachments.listForOwner, { ownerTable: "assets", assetId })).attachments).toHaveLength(1);
  });
});

describe("HEIC photo conversion", () => {
  async function addHeic(t: Boot["t"], client: Client, assetId: Id<"assets">, fileName = "IMG_0042.HEIC") {
    const storageId = await t.run(async (ctx) => ctx.storage.store(new Blob(["heic"], { type: "image/heic" })));
    const { attachmentId } = await client.mutation(api.attachments.record, {
      ownerTable: "assets",
      assetId,
      storageId,
      kind: "photo",
      fileName,
      contentType: "image/heic",
    });
    return { attachmentId, storageId };
  }

  test("recording a HEIC photo schedules its conversion; a JPEG does not", async () => {
    const { t, admin } = await boot();
    const assetId = await makeAsset(admin, "HEIC-1");
    await addAttachment(t, admin, assetId, "plain.jpg");
    const { attachmentId } = await addHeic(t, admin, assetId);
    const scheduled = await t.run(async (ctx) => ctx.db.system.query("_scheduled_functions").collect());
    const conversions = scheduled.filter((job) => job.name.includes("convertAttachment"));
    expect(conversions).toHaveLength(1);
    expect(conversions[0].args[0]).toEqual({ attachmentId });
  });

  test("lists only HEIC photos for the backfill", async () => {
    const { t, admin } = await boot();
    const assetId = await makeAsset(admin, "HEIC-2");
    await addAttachment(t, admin, assetId, "plain.jpg");
    const { attachmentId } = await addHeic(t, admin, assetId);
    expect(await t.query(internal.photoConvertDb.heicBatch, { skip: [] })).toEqual([attachmentId]);
    expect(await t.query(internal.photoConvertDb.heicBatch, { skip: [attachmentId] })).toEqual([]);
    expect(await t.query(internal.photoConvertDb.heicSource, { attachmentId })).toMatchObject({ attachmentId });
  });

  test("adopting the JPEG keeps the photo and preview, renames it, and drops the HEIC file", async () => {
    const { t, admin } = await boot();
    const assetId = await makeAsset(admin, "HEIC-3");
    const { attachmentId, storageId } = await addHeic(t, admin, assetId);
    await admin.mutation(api.attachments.setPreview, { assetId, attachmentId });

    const result = await t.mutation(internal.photoConvertDb.adoptConverted, {
      attachmentId,
      fromFileKey: null,
      fromStorageId: storageId,
      fileKey: "t/x/photo/converted",
    });
    expect(result).toEqual({ adopted: true });

    await t.run(async (ctx) => {
      const row = await ctx.db.get(attachmentId);
      expect(row).toMatchObject({ contentType: "image/jpeg", fileName: "IMG_0042.jpg", fileKey: "t/x/photo/converted" });
      expect(row?.storageId).toBeUndefined();
      expect(await ctx.db.system.get(storageId)).toBeNull();
      expect((await ctx.db.get(assetId))?.previewAttachmentId).toBe(attachmentId);
      const audits = (await ctx.db.query("auditEvents").collect()).filter(
        (event) => event.action === "catalog.attachment_converted",
      );
      expect(audits).toHaveLength(1);
    });
    // Already JPEG: nothing left to convert.
    expect(await t.query(internal.photoConvertDb.heicSource, { attachmentId })).toBeNull();
  });

  test("a photo removed or replaced while converting keeps its state", async () => {
    const { t, admin } = await boot();
    const assetId = await makeAsset(admin, "HEIC-4");
    const { attachmentId, storageId } = await addHeic(t, admin, assetId);
    const stale = await t.mutation(internal.photoConvertDb.adoptConverted, {
      attachmentId,
      fromFileKey: "t/x/photo/other",
      fromStorageId: null,
      fileKey: "t/x/photo/converted",
    });
    expect(stale).toEqual({ adopted: false });
    await t.run(async (ctx) => {
      const row = await ctx.db.get(attachmentId);
      expect(row).toMatchObject({ contentType: "image/heic", storageId });
    });

    await admin.mutation(api.attachments.remove, { assetId, attachmentId });
    const gone = await t.mutation(internal.photoConvertDb.adoptConverted, {
      attachmentId,
      fromFileKey: null,
      fromStorageId: storageId,
      fileKey: "t/x/photo/converted",
    });
    expect(gone).toEqual({ adopted: false });
  });
});

async function syncedCount(client: Client, key: string) {
  const location = await client.mutation(api.locations.create, { name: `Bin ${key}`, kind: "bin", code: `BIN-${key}` });
  const synced = await client.mutation(api.counts.sync, {
    clientSessionKey: `count-${key}`,
    locationId: location.locationId,
    lines: [
      { clientLineKey: `${key}-missing`, scannedCode: `UNKNOWN-${key}`, countedQuantity: 1 },
      { clientLineKey: `${key}-two`, scannedCode: `UNKNOWN2-${key}`, countedQuantity: 3 },
    ],
  });
  return synced.sessionId;
}

describe("count line photos", () => {
  test("records and lists photos on a count discrepancy line, with no preview", async () => {
    const { t, admin } = await boot();
    const sessionId = await syncedCount(admin, "P1");
    const review = await admin.query(api.counts.reviewLines, { sessionId, onlyDiscrepancies: true });
    expect(review.total).toBe(2);
    expect(review.lines.length).toBeGreaterThan(0);
    expect(review.lines.every((line) => line.discrepancy)).toBe(true);
    const countLineId = review.lines[0]!.id;

    const storageId = await t.run(async (ctx) => ctx.storage.store(new Blob(["x"], { type: "image/jpeg" })));
    const { attachmentId } = await admin.mutation(api.attachments.record, {
      ownerTable: "countLines",
      countLineId,
      storageId,
      kind: "photo",
      fileName: "damage.jpg",
      contentType: "image/jpeg",
    });
    const listed = await admin.query(api.attachments.listForOwner, { ownerTable: "countLines", countLineId });
    expect(listed.attachments.map((row) => row.id)).toEqual([attachmentId]);
    expect(listed.attachments[0]!.url).toBeTruthy();
    expect(listed.attachments[0]!.isPreview).toBe(false);
    expect(listed.previewAttachmentId).toBeNull();

    const audit = await t.run(async (ctx) =>
      (await ctx.db.query("auditEvents").collect()).find(
        (event) => event.action === "catalog.attachment_recorded" && event.entityTable === "countLines",
      ),
    );
    expect(audit?.entityId).toBe(countLineId);
  });

  test("another company cannot read, attach to, or review this count", async () => {
    const { t, admin, other } = await boot();
    const sessionId = await syncedCount(admin, "P2");
    const review = await admin.query(api.counts.reviewLines, { sessionId });
    const countLineId = review.lines[0]!.id;
    const storageId = await t.run(async (ctx) => ctx.storage.store(new Blob(["x"], { type: "image/jpeg" })));
    await expect(
      other.mutation(api.attachments.record, {
        ownerTable: "countLines",
        countLineId,
        storageId,
        kind: "photo",
        fileName: "x.jpg",
        contentType: "image/jpeg",
      }),
    ).rejects.toThrow(/not found/i);
    await expect(
      other.query(api.attachments.listForOwner, { ownerTable: "countLines", countLineId }),
    ).rejects.toThrow(/not found/i);
    await expect(other.query(api.counts.reviewLines, { sessionId })).rejects.toThrow(/not found/i);
  });

  test("a viewer can see count line photos but cannot add one", async () => {
    const { t, admin } = await boot();
    await admin.mutation(api.authz.upsertGroupMapping, { entraGroupObjectId: VIEWER_GROUP, roleKey: "viewer" });
    const viewer = await syncRole(t, {
      betterAuthUserId: "ba-viewer",
      entraObjectId: VIEWER_OID,
      displayName: "Vera",
      groupIds: [VIEWER_GROUP],
    });
    const sessionId = await syncedCount(admin, "P3");
    const countLineId = (await admin.query(api.counts.reviewLines, { sessionId })).lines[0]!.id;
    const storageId = await t.run(async (ctx) => ctx.storage.store(new Blob(["x"], { type: "image/jpeg" })));
    await expect(
      viewer.mutation(api.attachments.record, {
        ownerTable: "countLines",
        countLineId,
        storageId,
        kind: "photo",
        fileName: "x.jpg",
        contentType: "image/jpeg",
      }),
    ).rejects.toThrow(/Missing permission/);
    const listed = await viewer.query(api.attachments.listForOwner, { ownerTable: "countLines", countLineId });
    expect(listed.attachments).toEqual([]);
  });
});
