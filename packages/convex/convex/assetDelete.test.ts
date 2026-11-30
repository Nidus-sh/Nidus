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
const ADMIN_GROUP = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const ADMIN_OID = "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee";
const TECH_GROUP = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const TECH_OID = "ffffffff-ffff-4fff-8fff-ffffffffffff";

async function boot(overrides: Record<string, unknown> = { catalog: { softArchiveOnly: false } }) {
  process.env.MICROSOFT_TENANT_ID = TENANT_A;
  process.env.ITAM_BOOTSTRAP_ADMIN_GROUP_ID = ADMIN_GROUP;
  process.env.ITAM_SIGNUP_ENABLED = "true";
  delete process.env.ITAM_DISCOVERY_DRY_RUN;
  delete process.env.ITAM_LOCAL_DEV_BYPASS;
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
  const admin = t.withIdentity({ subject: "ba-admin" });
  const access = await admin.query(api.authz.getMyAccess, {});
  const tenantId = access.company?.id as Id<"tenants"> | undefined;
  const adminUserId = access.user?.id as Id<"users"> | undefined;
  if (!tenantId || !adminUserId) {
    throw new Error("missing company");
  }
  await t.run(async (ctx) => {
    await ctx.db.insert("platformTenetOverrides", {
      tenantId,
      settingsJson: JSON.stringify(overrides),
      updatedAt: Date.now(),
    });
  });
  const { categoryId } = await admin.mutation(api.categories.create, { name: "Laptops", kind: "asset" });
  return { t, admin, tenantId, adminUserId, categoryId };
}

type Booted = Awaited<ReturnType<typeof boot>>;

async function setOverrides(booted: Booted, overrides: Record<string, unknown>) {
  await booted.t.run(async (ctx) => {
    const rows = await ctx.db.query("platformTenetOverrides").collect();
    for (const row of rows) {
      await ctx.db.patch(row._id, { settingsJson: JSON.stringify(overrides), updatedAt: Date.now() });
    }
  });
}

async function sync(
  booted: Booted,
  provider: "intune" | "datto",
  devices: Array<{ externalId: string; name: string; serialRaw?: string }>,
  seenAt = Date.now(),
) {
  return booted.t.mutation(internal.discovery.applySyncBatch, {
    tenantId: booted.tenantId,
    provider,
    seenAt,
    devices,
  });
}

async function candidateFor(booted: Booted, source: "intune" | "datto", externalId: string) {
  return booted.t.run(async (ctx) =>
    ctx.db
      .query("discoveryCandidates")
      .withIndex("by_company_source_external", (q) =>
        q.eq("tenantId", booted.tenantId).eq("source", source).eq("externalId", externalId),
      )
      .unique(),
  );
}

async function approveCreate(booted: Booted, externalId: string) {
  const queue = await booted.admin.query(api.discovery.queue, { bucket: "new" });
  const candidate = queue.candidates.find((row) => row.externalId === externalId);
  if (!candidate) {
    throw new Error(`missing candidate ${externalId}`);
  }
  const created = await booted.admin.mutation(api.discovery.decide, {
    candidateId: candidate.id,
    decision: "approve_create",
    categoryId: booted.categoryId,
  });
  return created.assetId!;
}

const DEVICE = { externalId: "intune-1", name: "LT-KROFNRKAN", serialRaw: "SN-KROF-1" };

async function count(booted: Booted, table: "assetSerials" | "attachments" | "custodyAssignments" | "acknowledgments" | "assetTransfers" | "ticketAssetLinks" | "reliabilityReviews") {
  return booted.t.run(async (ctx) => (await ctx.db.query(table).collect()).length);
}

describe("permanent asset delete", () => {
  test("removes the asset and its dependents and writes asset.deleted", async () => {
    const booted = await boot();
    const { admin, t } = booted;
    const { assetId } = await admin.mutation(api.assets.create, {
      assetTag: "LAP-1",
      categoryId: booted.categoryId,
      name: "Spare laptop",
      condition: "good",
      status: "in_stock",
      serials: [{ serialRaw: "SER-1", isPrimary: true }],
      customFields: [],
    });
    const storageId = await t.run(async (ctx) => ctx.storage.store(new Blob(["x"], { type: "image/jpeg" })));
    await admin.mutation(api.attachments.record, {
      ownerTable: "assets",
      assetId,
      storageId,
      kind: "photo",
      fileName: "front.jpg",
      contentType: "image/jpeg",
    });
    await admin.mutation(api.custody.assign, { assetId, assigneeId: booted.adminUserId });
    await expect(admin.mutation(api.assets.purge, { assetId })).rejects.toThrow(/return the asset/i);
    await admin.mutation(api.custody.returnToStock, { assetId, returnCondition: "good" });
    await t.run(async (ctx) => {
      const now = Date.now();
      const ticketId = await ctx.db.insert("tickets", {
        tenantId: booted.tenantId,
        freshdeskTicketId: "1",
        subject: "Broken",
        status: "open",
        openedAt: now,
        origin: "manual",
        classification: "hardware",
        assetTagsSeen: ["LAP-1"],
      });
      await ctx.db.insert("ticketAssetLinks", {
        tenantId: booted.tenantId,
        ticketId,
        assetId,
        linkSource: "manual",
        openedAt: now,
        qualifying: true,
        linkedAt: now,
      });
      await ctx.db.insert("reliabilityReviews", {
        tenantId: booted.tenantId,
        assetId,
        windowStart: now - 1000,
        windowEnd: now,
        qualifyingTicketCount: 3,
        status: "open",
        openedAt: now,
      });
    });
    expect(await count(booted, "custodyAssignments")).toBe(1);
    expect(await count(booted, "assetSerials")).toBe(1);
    expect(await count(booted, "acknowledgments")).toBeGreaterThan(0);

    const result = await admin.mutation(api.assets.purge, { assetId });
    expect(result.discoveryReturned).toBe(0);
    await expect(admin.query(api.assets.get, { assetId })).rejects.toThrow(/not found/i);
    for (const table of ["assetSerials", "attachments", "custodyAssignments", "acknowledgments", "ticketAssetLinks", "reliabilityReviews"] as const) {
      expect(await count(booted, table)).toBe(0);
    }
    expect(await t.run(async (ctx) => ctx.storage.getUrl(storageId))).toBeNull();
    const audit = await t.run(async (ctx) =>
      ctx.db
        .query("auditEvents")
        .withIndex("by_action", (q) => q.eq("action", "asset.deleted"))
        .collect(),
    );
    expect(audit).toHaveLength(1);
    expect(audit[0]?.actorUserId).toBe(booted.adminUserId);
    expect(JSON.parse(audit[0]?.beforeJson ?? "{}")).toMatchObject({ assetTag: "LAP-1", name: "Spare laptop" });
    expect(JSON.parse(audit[0]?.metadataJson ?? "{}")).toMatchObject({
      deletedBy: { name: "Ada Admin" },
      removed: { serials: 1, photos: 1, assignments: 1, ticketLinks: 1, reliabilityReviews: 1 },
    });
  });

  test("removes module rows for the asset and unlinks a vehicle, leaving other assets alone", async () => {
    const booted = await boot();
    const { admin, t, tenantId, adminUserId } = booted;
    const create = (assetTag: string) =>
      admin.mutation(api.assets.create, {
        assetTag,
        categoryId: booted.categoryId,
        name: assetTag,
        condition: "good",
        status: "in_stock",
        serials: [],
        customFields: [],
      });
    const { assetId } = await create("LAP-1");
    const { assetId: otherId } = await create("LAP-2");
    const vehicleId = await t.run(async (ctx) => {
      const now = Date.now();
      const licenseId = await ctx.db.insert("softwareLicenses", {
        tenantId, name: "Office", kind: "subscription", autoRenews: true, isArchived: false, createdAt: now, updatedAt: now,
      });
      const contractId = await ctx.db.insert("contracts", {
        tenantId, name: "Support", kind: "support", autoRenews: false, isArchived: false, createdAt: now, updatedAt: now,
      });
      const projectId = await ctx.db.insert("projects", {
        tenantId, name: "Refresh", status: "active", members: [], locationIds: [], searchText: "refresh", isArchived: false, createdAt: now, updatedAt: now,
      });
      for (const id of [assetId, otherId]) {
        await ctx.db.insert("licenseSeats", { tenantId, licenseId, assetId: id, holderName: "LAP", assignedAt: now });
        await ctx.db.insert("contractAssets", { tenantId, contractId, assetId: id, addedAt: now });
        await ctx.db.insert("maintenanceRecords", {
          tenantId, assetId: id, kind: "repair", status: "done", title: "Screen", openedAt: now, openedByUserId: adminUserId,
        });
        await ctx.db.insert("assetDisposals", {
          tenantId, assetId: id, method: "recycled", disposedDay: "2026-11-01", wipeMethod: "nist_purge",
          previousStatus: "in_stock", createdByUserId: adminUserId, createdAt: now,
        });
        await ctx.db.insert("loanerAssets", { tenantId, assetId: id, addedAt: now });
        await ctx.db.insert("loans", {
          tenantId, assetId: id, borrowerName: "Bo", startAt: now, endAt: now + 1000, status: "returned", createdByUserId: adminUserId, createdAt: now,
        });
        await ctx.db.insert("projectLinks", { tenantId, projectId, kind: "asset", targetId: id, createdAt: now });
      }
      const id = await ctx.db.insert("vehicles", {
        tenantId, name: "Van", ownership: "company", unit: "mi", assetId, isArchived: false, createdAt: now, updatedAt: now,
      });
      return id;
    });

    await admin.mutation(api.assets.purge, { assetId });

    const left = await t.run(async (ctx) => {
      const tables = ["licenseSeats", "contractAssets", "maintenanceRecords", "assetDisposals", "loanerAssets", "loans"] as const;
      const out: Record<string, string[]> = {};
      for (const table of tables) {
        out[table] = (await ctx.db.query(table).collect()).map((row) => String(row.assetId));
      }
      out.projectLinks = (await ctx.db.query("projectLinks").collect()).map((row) => row.targetId);
      return out;
    });
    for (const ids of Object.values(left)) {
      expect(ids).toEqual([String(otherId)]);
    }
    const vehicle = await t.run(async (ctx) => ctx.db.get(vehicleId));
    expect(vehicle?.assetId).toBeUndefined();
    const audit = await t.run(async (ctx) =>
      ctx.db.query("auditEvents").withIndex("by_action", (q) => q.eq("action", "asset.deleted")).collect(),
    );
    expect(JSON.parse(audit[0]?.metadataJson ?? "{}").removed).toMatchObject({
      licenseSeats: 1, contractLinks: 1, maintenance: 1, disposals: 1, loans: 1, loanerEntries: 1, projectLinks: 1, vehiclesUnlinked: 1,
    });
  });

  test("needs assets.archive (a tech cannot delete) and respects Soft archive only", async () => {
    const booted = await boot();
    const { admin, t } = booted;
    await admin.mutation(api.authz.upsertGroupMapping, { entraGroupObjectId: TECH_GROUP, roleKey: "tech" });
    await t.mutation(internal.authz.applyDirectorySync, {
      betterAuthUserId: "ba-tech",
      entraObjectId: TECH_OID,
      entraTenantId: TENANT_A,
      displayName: "Theo",
      groupIds: [TECH_GROUP],
      source: "graph",
    });
    const tech = t.withIdentity({ subject: "ba-tech" });
    const { assetId } = await admin.mutation(api.assets.create, {
      assetTag: "LAP-2",
      categoryId: booted.categoryId,
      name: "Desk laptop",
      condition: "good",
      status: "in_stock",
      serials: [],
      customFields: [],
    });
    await expect(tech.mutation(api.assets.purge, { assetId })).rejects.toThrow(/permission|not allowed|forbidden/i);
    await setOverrides(booted, {});
    expect((await admin.query(api.assets.get, { assetId })).hardDeleteEnabled).toBe(false);
    await expect(admin.mutation(api.assets.purge, { assetId })).rejects.toThrow(/soft archive/i);
    await setOverrides(booted, { catalog: { softArchiveOnly: false } });
    expect((await admin.query(api.assets.get, { assetId })).hardDeleteEnabled).toBe(true);
    await admin.mutation(api.assets.purge, { assetId });
    await expect(admin.query(api.assets.get, { assetId })).rejects.toThrow(/not found/i);
  });
});

describe("deleting a discovered asset returns the device to Discovery", () => {
  test("the Intune candidate goes back to pending, unlinked, and shows in New", async () => {
    const booted = await boot();
    const seenAt = Date.now();
    await sync(booted, "intune", [DEVICE], seenAt);
    const assetId = await approveCreate(booted, "intune-1");
    const detail = await booted.admin.query(api.assets.get, { assetId });
    expect(detail.discoverySources).toEqual(["intune"]);

    const result = await booted.admin.mutation(api.assets.purge, { assetId });
    expect(result.discoveryReturned).toBe(1);
    const candidate = await candidateFor(booted, "intune", "intune-1");
    expect(candidate).toMatchObject({ status: "pending", requiresReview: true });
    expect(candidate?.proposedAssetId).toBeUndefined();
    const record = await booted.t.run(async (ctx) =>
      ctx.db
        .query("assetSourceRecords")
        .withIndex("by_company_source_external", (q) =>
          q.eq("tenantId", booted.tenantId).eq("source", "intune").eq("externalId", "intune-1"),
        )
        .unique(),
    );
    expect(record?.assetId).toBeUndefined();

    let queue = await booted.admin.query(api.discovery.queue, { bucket: "new" });
    expect(queue.candidates.map((row) => row.externalId)).toEqual(["intune-1"]);
    expect(queue.candidates[0]).toMatchObject({ requiresReview: true, linkedAssetId: null });
    expect(queue.counts.new).toBe(1);
    expect(queue.counts.approved).toBe(0);

    // The next sync does not skip it or re-lock it as approved.
    await sync(booted, "intune", [DEVICE], seenAt + 1000);
    queue = await booted.admin.query(api.discovery.queue, { bucket: "new" });
    expect(queue.candidates.map((row) => row.externalId)).toEqual(["intune-1"]);

    // A person can approve it again; that clears the review flag.
    const again = await approveCreate(booted, "intune-1");
    expect(again).not.toBe(assetId);
    expect((await candidateFor(booted, "intune", "intune-1"))?.requiresReview).toBeUndefined();
  });

  test("auto-approve does not recreate the deleted asset", async () => {
    const booted = await boot({ catalog: { softArchiveOnly: false }, discovery: { requireHumanApproval: false } });
    const seenAt = Date.now();
    const first = await sync(booted, "intune", [DEVICE], seenAt);
    expect(first.assetsCreated).toBe(1);
    const { assets } = await booted.admin.query(api.assets.list, {});
    expect(assets).toHaveLength(1);
    await booted.admin.mutation(api.assets.purge, { assetId: assets[0]!.id });

    const next = await sync(booted, "intune", [DEVICE, { externalId: "intune-2", name: "LT-NEW", serialRaw: "SN-NEW" }], seenAt + 1000);
    expect(next.assetsCreated).toBe(1);
    const after = await booted.admin.query(api.assets.list, {});
    expect(after.assets.map((asset) => asset.name)).toEqual(["LT-NEW"]);
    const queue = await booted.admin.query(api.discovery.queue, { bucket: "new" });
    expect(queue.candidates.map((row) => row.externalId)).toEqual(["intune-1"]);
  });

  test("a device missing from Intune when its asset is deleted stays in Absent until it returns", async () => {
    const booted = await boot();
    const seenAt = Date.now();
    await sync(booted, "intune", [DEVICE], seenAt);
    const assetId = await approveCreate(booted, "intune-1");
    await sync(booted, "intune", [], seenAt + 1000);
    expect((await candidateFor(booted, "intune", "intune-1"))?.absentSince).toBe(seenAt + 1000);

    const result = await booted.admin.mutation(api.assets.purge, { assetId });
    expect(result.discoveryReturnedAbsent).toBe(1);
    let newQueue = await booted.admin.query(api.discovery.queue, { bucket: "new" });
    expect(newQueue.candidates).toHaveLength(0);
    expect(newQueue.counts.new).toBe(0);
    const absent = await booted.admin.query(api.discovery.queue, { bucket: "absent" });
    expect(absent.candidates.map((row) => row.externalId)).toEqual(["intune-1"]);
    expect(absent.counts.absent).toBe(1);

    await sync(booted, "intune", [DEVICE], seenAt + 2000);
    newQueue = await booted.admin.query(api.discovery.queue, { bucket: "new" });
    expect(newQueue.candidates.map((row) => row.externalId)).toEqual(["intune-1"]);
    expect(newQueue.candidates[0]?.absentSince).toBeNull();
  });

  test("Datto works the same way, and a serial-match proposal is dropped", async () => {
    const booted = await boot();
    const seenAt = Date.now();
    await sync(booted, "datto", [{ externalId: "datto-1", name: "DT-1", serialRaw: "SN-DT-1" }], seenAt);
    const assetId = await approveCreate(booted, "datto-1");
    // An Intune device with the same serial is proposed for the same asset.
    await sync(booted, "intune", [{ externalId: "intune-9", name: "DT-1", serialRaw: "SN-DT-1" }], seenAt);
    const proposed = await candidateFor(booted, "intune", "intune-9");
    expect(proposed?.proposedAssetId).toBe(assetId);

    const result = await booted.admin.mutation(api.assets.purge, { assetId });
    expect(result.discoveryReturned).toBe(2);
    const datto = await candidateFor(booted, "datto", "datto-1");
    expect(datto).toMatchObject({ status: "pending", requiresReview: true });
    const intune = await candidateFor(booted, "intune", "intune-9");
    expect(intune?.proposedAssetId).toBeUndefined();
    expect(intune?.conflictFlags.some((flag) => flag.startsWith("asset_field:"))).toBe(false);
  });

  test("a manual asset with no source link deletes cleanly and touches no candidate", async () => {
    const booted = await boot();
    await sync(booted, "intune", [{ externalId: "intune-5", name: "Other", serialRaw: "SN-OTHER" }]);
    const before = await candidateFor(booted, "intune", "intune-5");
    const { assetId } = await booted.admin.mutation(api.assets.create, {
      assetTag: "MAN-1",
      categoryId: booted.categoryId,
      name: "Hand made",
      condition: "good",
      status: "in_stock",
      serials: [],
      customFields: [],
    });
    expect((await booted.admin.query(api.assets.get, { assetId })).discoverySources).toEqual([]);
    const result = await booted.admin.mutation(api.assets.purge, { assetId });
    expect(result.discoveryReturned).toBe(0);
    const after = await candidateFor(booted, "intune", "intune-5");
    expect(after).toEqual(before);
  });
});
