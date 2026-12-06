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
const TENANT_B = "22222222-2222-4222-8222-222222222222";
const CLIENT_B = "33333333-3333-4333-8333-333333333333";
const ADMIN_GROUP = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const TECH_GROUP = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const VIEWER_GROUP = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
const INVENTORY_GROUP = "99999999-9999-4999-8999-999999999999";
const ADMIN_OID = "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee";
const TECH_OID = "ffffffff-ffff-4fff-8fff-ffffffffffff";
const VIEWER_OID = "12121212-1212-4212-8212-121212121212";
const INVENTORY_OID = "abababab-abab-4aba-8aba-abababababab";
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

async function layout(admin: Awaited<ReturnType<typeof boot>>["admin"]) {
  const office = await admin.mutation(api.locations.create, {
    name: "HQ",
    kind: "office",
    code: "HQ",
  });
  const cage = await admin.mutation(api.locations.create, {
    name: "Cage",
    kind: "room",
    code: "CAGE",
    parentId: office.locationId,
  });
  const bin = await admin.mutation(api.locations.create, {
    name: "Bin A",
    kind: "bin",
    code: "BIN-A",
    parentId: cage.locationId,
  });
  const item = await admin.mutation(api.stock.create, { sku: "cable-hdmi", name: "HDMI cable" });
  await admin.mutation(api.stock.move, {
    stockItemId: item.stockItemId,
    movementType: "receipt",
    quantity: 10,
    toLocationId: cage.locationId,
    idempotencyKey: "receipt-cage",
  });
  return { office, cage, bin, item };
}

describe("operations", () => {
  test("confirms a transfer with the actual quantity, replays it, and rolls back a rejected movement", async () => {
    const { t, admin } = await boot();
    const { cage, bin, item } = await layout(admin);
    const confirmed = await admin.mutation(api.stock.confirmTransfer, {
      stockItemId: item.stockItemId,
      fromLocationId: cage.locationId,
      toLocationId: bin.locationId,
      expectedQuantity: 4,
      actualQuantity: 2,
      idempotencyKey: "xfer-1",
    });
    expect(confirmed.applied).toBe(true);
    expect(confirmed.replayed).toBe(false);
    expect(confirmed.discrepancyId).toBeTruthy();
    const replay = await admin.mutation(api.stock.confirmTransfer, {
      stockItemId: item.stockItemId,
      fromLocationId: cage.locationId,
      toLocationId: bin.locationId,
      expectedQuantity: 4,
      actualQuantity: 2,
      idempotencyKey: "xfer-1",
    });
    expect(replay).toMatchObject({
      applied: true,
      replayed: true,
      movementId: confirmed.movementId,
      discrepancyId: confirmed.discrepancyId,
    });
    const detail = await admin.query(api.stock.get, { stockItemId: item.stockItemId });
    expect(detail.balances).toEqual(
      expect.arrayContaining([
        { locationId: cage.locationId, locationName: "Cage", quantity: 8 },
        { locationId: bin.locationId, locationName: "Bin A", quantity: 2 },
      ]),
    );
    expect(detail.balances).toHaveLength(2);
    const activity = await admin.query(api.operations.list, {});
    expect(activity.stockTransfers).toHaveLength(1);
    expect(activity.stockTransfers[0]).toMatchObject({
      quantity: 2,
      actorName: "Ada Admin",
      fromPath: "/hq/cage",
      toPath: "/hq/cage/bin-a",
    });
    expect(activity.stockTransfers[0]?.createdAt).toEqual(expect.any(Number));

    const before = await t.run(async (ctx) => ({
      movements: (await ctx.db.query("stockMovements").collect()).length,
      audits: (await ctx.db.query("auditEvents").collect()).filter((event) => event.action === "stock.moved").length,
    }));
    await expect(
      admin.mutation(api.stock.move, {
        stockItemId: item.stockItemId,
        movementType: "issue",
        quantity: 100,
        fromLocationId: cage.locationId,
      }),
    ).rejects.toThrow(/negative/);
    const after = await t.run(async (ctx) => ({
      movements: (await ctx.db.query("stockMovements").collect()).length,
      audits: (await ctx.db.query("auditEvents").collect()).filter((event) => event.action === "stock.moved").length,
      cage: await ctx.db
        .query("stockBalances")
        .withIndex("by_item", (q) => q.eq("stockItemId", item.stockItemId))
        .collect(),
    }));
    expect(after.movements).toBe(before.movements);
    expect(after.audits).toBe(before.audits);
    expect(after.cage.find((row) => row.locationId === cage.locationId)?.quantity).toBe(8);

    const short = await admin.mutation(api.stock.confirmTransfer, {
      stockItemId: item.stockItemId,
      fromLocationId: cage.locationId,
      toLocationId: bin.locationId,
      expectedQuantity: 20,
      actualQuantity: 20,
      idempotencyKey: "xfer-short",
    });
    expect(short.applied).toBe(false);
    expect(short.movementId).toBeNull();
    expect(short.discrepancyId).toBeTruthy();
    const still = await admin.query(api.stock.get, { stockItemId: item.stockItemId });
    expect(still.balances.find((row) => row.locationId === cage.locationId)?.quantity).toBe(8);
    expect(still.movements.filter((row) => row.movementType === "transfer")).toHaveLength(1);
    const open = await admin.query(api.discrepancies.list, { status: "open" });
    expect(open.discrepancies.map((row) => row.id).sort()).toEqual(
      [confirmed.discrepancyId, short.discrepancyId].sort(),
    );
    expect(open.discrepancies.every((row) => row.actorName === "Ada Admin" && row.createdAt > 0)).toBe(true);
  });

  test("syncs an offline count once, leaves on-hand alone, and adjusts only after approval", async () => {
    const { admin } = await boot();
    const { cage, bin, item } = await layout(admin);
    await admin.mutation(api.stock.confirmTransfer, {
      stockItemId: item.stockItemId,
      fromLocationId: cage.locationId,
      toLocationId: bin.locationId,
      expectedQuantity: 2,
      actualQuantity: 2,
      idempotencyKey: "xfer-exact",
    });
    const locationsBefore = (await admin.query(api.locations.list, {})).locations.length;
    const assetsBefore = (await admin.query(api.assets.list, {})).assets.length;
    const synced = await admin.mutation(api.counts.sync, {
      clientSessionKey: "count-1",
      lines: [
        { clientLineKey: "line-loc", scannedCode: "LOC:BIN-A", countedQuantity: 1 },
        { clientLineKey: "line-sku", scannedCode: "SKU:CABLE-HDMI", countedQuantity: 5 },
        { clientLineKey: "line-unknown", scannedCode: "NOT-A-REAL-CODE", countedQuantity: 1 },
      ],
    });
    expect(synced).toMatchObject({ applied: 3, skipped: 0, unresolved: 1, replayed: false });
    expect(synced.discrepancies).toBeGreaterThanOrEqual(2);
    const replay = await admin.mutation(api.counts.sync, {
      clientSessionKey: "count-1",
      lines: [
        { clientLineKey: "line-loc", scannedCode: "LOC:BIN-A", countedQuantity: 1 },
        { clientLineKey: "line-sku", scannedCode: "SKU:CABLE-HDMI", countedQuantity: 5 },
        { clientLineKey: "line-unknown", scannedCode: "NOT-A-REAL-CODE", countedQuantity: 1 },
      ],
    });
    expect(replay).toMatchObject({ applied: 0, skipped: 3, replayed: true });
    const detail = await admin.query(api.stock.get, { stockItemId: item.stockItemId });
    expect(detail.balances.find((row) => row.locationId === bin.locationId)?.quantity).toBe(2);
    expect(detail.movements.some((row) => row.movementType === "adjustment" || row.movementType === "count")).toBe(
      false,
    );
    expect((await admin.query(api.locations.list, {})).locations).toHaveLength(locationsBefore);
    expect((await admin.query(api.assets.list, {})).assets).toHaveLength(assetsBefore);
    const session = await admin.query(api.counts.get, { sessionId: synced.sessionId });
    expect(session.locationId).toBe(bin.locationId);
    expect(session.startedByUserId).toBeTruthy();
    const stockLine = session.lines.find((line) => line.clientLineKey === "line-sku");
    expect(stockLine).toMatchObject({
      kind: "stock",
      countedQuantity: 5,
      expectedQuantity: 2,
      discrepancy: true,
      reviewStatus: "open",
    });

    const open = await admin.query(api.discrepancies.list, {});
    const stockDiscrepancy = open.discrepancies.find((row) => row.stockItemId === item.stockItemId);
    expect(stockDiscrepancy?.source).toBe("count");
    const dismissed = await admin.mutation(api.discrepancies.resolve, {
      discrepancyId: stockDiscrepancy!.id,
      decision: "dismiss",
    });
    expect(dismissed.movementId).toBeNull();
    expect(
      (await admin.query(api.stock.get, { stockItemId: item.stockItemId })).balances.find(
        (row) => row.locationId === bin.locationId,
      )?.quantity,
    ).toBe(2);

    const again = await admin.mutation(api.counts.sync, {
      clientSessionKey: "count-2",
      locationCode: "BIN-A",
      lines: [{ clientLineKey: "line-sku-2", scannedCode: "SKU:CABLE-HDMI", countedQuantity: 5 }],
    });
    const review = await admin.query(api.discrepancies.list, { status: "open" });
    const pending = review.discrepancies.find((row) => row.countSessionId === again.sessionId && row.stockItemId);
    expect(pending).toBeTruthy();
    const adjusted = await admin.mutation(api.discrepancies.resolve, {
      discrepancyId: pending!.id,
      decision: "adjust",
    });
    expect(adjusted.replayed).toBe(false);
    expect(adjusted.movementId).toBeTruthy();
    const repeat = await admin.mutation(api.discrepancies.resolve, {
      discrepancyId: pending!.id,
      decision: "adjust",
    });
    expect(repeat).toMatchObject({ replayed: true, movementId: adjusted.movementId });
    const after = await admin.query(api.stock.get, { stockItemId: item.stockItemId });
    expect(after.balances.find((row) => row.locationId === bin.locationId)?.quantity).toBe(5);
    expect(after.movements.filter((row) => row.movementType === "adjustment")).toHaveLength(1);
    const feed = await admin.query(api.operations.list, {});
    expect(feed.adjustments).toHaveLength(1);
    expect(feed.adjustments[0]).toMatchObject({ quantity: 3, actorName: "Ada Admin" });
    const sessions = await admin.query(api.counts.list, {});
    expect(sessions.sessions.some((row) => row.id === synced.sessionId && row.startedByName === "Ada Admin")).toBe(
      true,
    );
  });

  test("hides another company's operations and enforces inventory and tech permissions", async () => {
    const { t, admin, other } = await boot();
    await admin.mutation(api.authz.upsertGroupMapping, {
      entraGroupObjectId: TECH_GROUP,
      roleKey: "tech",
    });
    await admin.mutation(api.authz.upsertGroupMapping, {
      entraGroupObjectId: INVENTORY_GROUP,
      roleKey: "inventory",
    });
    await admin.mutation(api.authz.upsertGroupMapping, {
      entraGroupObjectId: VIEWER_GROUP,
      roleKey: "viewer",
    });
    const tech = await syncRole(t, {
      betterAuthUserId: "ba-tech",
      entraObjectId: TECH_OID,
      displayName: "Theo",
      groupIds: [TECH_GROUP],
    });
    const inventory = await syncRole(t, {
      betterAuthUserId: "ba-inventory",
      entraObjectId: INVENTORY_OID,
      displayName: "Ivy",
      groupIds: [INVENTORY_GROUP],
    });
    const viewer = await syncRole(t, {
      betterAuthUserId: "ba-viewer",
      entraObjectId: VIEWER_OID,
      displayName: "Vera",
      groupIds: [VIEWER_GROUP],
    });
    const { office, cage, bin, item } = await layout(admin);
    const category = await admin.mutation(api.categories.create, { name: "Laptops", kind: "asset" });
    const created = await admin.mutation(api.assets.create, {
      assetTag: "LAP-1",
      categoryId: category.categoryId,
      name: "Spare laptop",
      condition: "good",
      status: "in_stock",
      locationId: cage.locationId,
      serials: [],
      customFields: [],
    });
    const people = await admin.query(api.people.list, {});
    const assignee = people.people.find((person) => person.displayName === "Vera");
    expect(assignee).toBeTruthy();
    await admin.mutation(api.custody.assign, {
      assetId: created.assetId,
      assigneeId: assignee!.id,
    });

    const foreign = await other.mutation(api.locations.create, { name: "Other", kind: "room", code: "OTHER" });
    const before = await t.run(async (ctx) => ({
      transfers: (await ctx.db.query("assetTransfers").collect()).length,
      discrepancies: (await ctx.db.query("discrepancies").collect()).length,
      audits: (await ctx.db.query("auditEvents").collect()).filter((event) => event.action === "catalog.asset_transferred")
        .length,
    }));
    await expect(
      admin.mutation(api.assets.transferLocation, {
        assetId: created.assetId,
        toLocationId: foreign.locationId,
        idempotencyKey: "asset-foreign",
      }),
    ).rejects.toThrow(/not found/i);
    const afterReject = await t.run(async (ctx) => ({
      transfers: (await ctx.db.query("assetTransfers").collect()).length,
      discrepancies: (await ctx.db.query("discrepancies").collect()).length,
      audits: (await ctx.db.query("auditEvents").collect()).filter((event) => event.action === "catalog.asset_transferred")
        .length,
      asset: await ctx.db.get(created.assetId),
    }));
    expect(afterReject.transfers).toBe(before.transfers);
    expect(afterReject.discrepancies).toBe(before.discrepancies);
    expect(afterReject.audits).toBe(before.audits);
    expect(afterReject.asset?.locationId).toBe(cage.locationId);
    expect(afterReject.asset?.assigneeId).toBe(assignee!.id);

    await expect(
      other.mutation(api.stock.confirmTransfer, {
        stockItemId: item.stockItemId,
        fromLocationId: cage.locationId,
        toLocationId: bin.locationId,
        expectedQuantity: 1,
        actualQuantity: 1,
      }),
    ).rejects.toThrow(/not found/i);

    const moved = await tech.mutation(api.assets.transferLocation, {
      assetId: created.assetId,
      toLocationId: bin.locationId,
      expectedFromLocationId: cage.locationId,
      actualFromLocationId: office.locationId,
      idempotencyKey: "asset-1",
    });
    expect(moved.moved).toBe(true);
    expect(moved.discrepancyId).toBeTruthy();
    const asset = await admin.query(api.assets.get, { assetId: created.assetId });
    expect(asset.locationId).toBe(bin.locationId);
    expect(asset.assigneeId).toBe(assignee!.id);
    expect(asset.status).toBe("assigned");
    const feed = await admin.query(api.operations.list, {});
    expect(feed.assetTransfers[0]).toMatchObject({
      assetTag: "LAP-1",
      assigneeName: "Vera",
      discrepancy: true,
      actorName: "Theo",
      fromPath: "/hq/cage",
      toPath: "/hq/cage/bin-a",
    });

    await expect(
      inventory.mutation(api.assets.transferLocation, {
        assetId: created.assetId,
        toLocationId: cage.locationId,
      }),
    ).rejects.toThrow(/Missing permission/);
    await expect(
      tech.mutation(api.stock.confirmTransfer, {
        stockItemId: item.stockItemId,
        fromLocationId: cage.locationId,
        toLocationId: bin.locationId,
        expectedQuantity: 1,
        actualQuantity: 1,
      }),
    ).rejects.toThrow(/Missing permission/);
    await expect(
      viewer.mutation(api.counts.sync, {
        clientSessionKey: "count-viewer",
        lines: [{ clientLineKey: "line-1", scannedCode: "LAP-1", countedQuantity: 1 }],
      }),
    ).rejects.toThrow(/Missing permission/);

    const counted = await tech.mutation(api.counts.sync, {
      clientSessionKey: "count-tech",
      locationCode: "BIN-A",
      lines: [
        { clientLineKey: "line-asset", scannedCode: "LAP-1", countedQuantity: 2 },
        { clientLineKey: "line-stock", scannedCode: "SKU:CABLE-HDMI", countedQuantity: 9 },
      ],
    });
    const open = await inventory.query(api.discrepancies.list, {});
    const assetDiscrepancy = open.discrepancies.find((row) => row.assetId === created.assetId && row.source === "count");
    const stockDiscrepancy = open.discrepancies.find((row) => row.stockItemId === item.stockItemId);
    expect(assetDiscrepancy).toBeTruthy();
    expect(stockDiscrepancy).toBeTruthy();
    expect(counted.sessionId).toBeTruthy();
    await expect(
      tech.mutation(api.discrepancies.resolve, {
        discrepancyId: stockDiscrepancy!.id,
        decision: "adjust",
      }),
    ).rejects.toThrow(/Missing permission/);
    await expect(
      tech.mutation(api.discrepancies.resolve, {
        discrepancyId: stockDiscrepancy!.id,
        decision: "dismiss",
      }),
    ).rejects.toThrow(/Missing permission/);
    await tech.mutation(api.discrepancies.resolve, {
      discrepancyId: assetDiscrepancy!.id,
      decision: "dismiss",
    });
    const onHand = await admin.query(api.stock.get, { stockItemId: item.stockItemId });
    expect(onHand.balances.find((row) => row.locationId === cage.locationId)?.quantity).toBe(10);
    await inventory.mutation(api.discrepancies.resolve, {
      discrepancyId: stockDiscrepancy!.id,
      decision: "adjust",
    });
    const adjusted = await admin.query(api.stock.get, { stockItemId: item.stockItemId });
    expect(adjusted.balances.find((row) => row.locationId === bin.locationId)?.quantity).toBe(9);

    await expect(other.query(api.discrepancies.get, { discrepancyId: stockDiscrepancy!.id })).rejects.toThrow(
      /not found/i,
    );
    await expect(other.query(api.counts.get, { sessionId: counted.sessionId })).rejects.toThrow(/not found/i);
    expect((await other.query(api.discrepancies.list, {})).discrepancies).toEqual([]);
    expect((await other.query(api.operations.list, {})).stockTransfers).toEqual([]);
    expect((await other.query(api.counts.list, {})).sessions).toEqual([]);
  });
  test("removes a stock item: blocks remaining stock, writes it off on request, and restores", async () => {
    const { admin, other } = await boot();
    const { bin, cage, item } = await layout(admin);
    await admin.mutation(api.stock.move, {
      stockItemId: item.stockItemId,
      movementType: "receipt",
      quantity: 3,
      toLocationId: bin.locationId,
    });

    await expect(admin.mutation(api.stock.archive, { stockItemId: item.stockItemId })).rejects.toThrow(
      /remaining quantity/,
    );
    await expect(
      other.mutation(api.stock.archive, { stockItemId: item.stockItemId, writeOffRemaining: true }),
    ).rejects.toThrow();

    const removed = await admin.mutation(api.stock.archive, {
      stockItemId: item.stockItemId,
      writeOffRemaining: true,
    });
    expect(removed.writtenOff).toBe(13);
    expect((await admin.query(api.stock.list, {})).items).toEqual([]);
    const detail = await admin.query(api.stock.get, { stockItemId: item.stockItemId });
    expect(detail.balances.every((row) => row.quantity === 0)).toBe(true);
    const writeOffs = detail.movements.filter((row) => row.movementType === "adjustment");
    expect(writeOffs.map((row) => row.quantity).sort((a, b) => a - b)).toEqual([-10, -3]);
    expect(new Set(writeOffs.map((row) => row.toLocationId))).toEqual(new Set([cage.locationId, bin.locationId]));

    const again = await admin.mutation(api.stock.archive, { stockItemId: item.stockItemId });
    expect(again.writtenOff).toBe(0);

    await admin.mutation(api.stock.restore, { stockItemId: item.stockItemId });
    const listed = (await admin.query(api.stock.list, {})).items;
    expect(listed.map((row) => [row.sku, row.onHand])).toEqual([["CABLE-HDMI", 0]]);
  });
});
