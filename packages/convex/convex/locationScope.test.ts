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
const TECH_GROUP = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const INVENTORY_GROUP = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
const ADMIN_OID = "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee";
const TECH_OID = "12121212-1212-4212-8212-121212121212";
const INV_OID = "34343434-3434-4343-8343-343434343434";
const OTHER_OID = "56565656-5656-4565-8565-565656565656";

async function boot() {
  process.env.MICROSOFT_TENANT_ID = TENANT_A;
  process.env.ITAM_BOOTSTRAP_ADMIN_GROUP_ID = ADMIN_GROUP;
  process.env.ITAM_SIGNUP_ENABLED = "true";
  delete process.env.ITAM_EMAIL_API_KEY;
  delete process.env.ITAM_EMAIL_FROM;
  const t = convexTest(schema, modules);
  await t.mutation(api.authz.ensureSystemRoles, {});
  const sync = (betterAuthUserId: string, entraObjectId: string, displayName: string, groupIds: string[], tenant = TENANT_A) =>
    t.mutation(internal.authz.applyDirectorySync, {
      betterAuthUserId,
      entraObjectId,
      entraTenantId: tenant,
      displayName,
      email: `${betterAuthUserId}@example.com`,
      groupIds,
      source: "graph",
    });
  await sync("ba-admin", ADMIN_OID, "Ada Admin", [ADMIN_GROUP]);
  const admin = t.withIdentity({ subject: "ba-admin" });
  await admin.mutation(api.authz.upsertGroupMapping, { entraGroupObjectId: TECH_GROUP, roleKey: "tech" });
  await admin.mutation(api.authz.upsertGroupMapping, { entraGroupObjectId: INVENTORY_GROUP, roleKey: "inventory" });
  const tech = await sync("ba-tech", TECH_OID, "Tim Tech", [TECH_GROUP]);
  const inv = await sync("ba-inv", INV_OID, "Ivy Inventory", [INVENTORY_GROUP]);
  await admin.mutation(internal.tenants.provision, {
    name: "Northwind",
    slug: "northwind",
    entraDirectoryId: TENANT_B,
    clientId: CLIENT_B,
    clientSecret: "northwind-secret",
  });
  await sync("ba-other", OTHER_OID, "Bea North", [], TENANT_B);
  const other = t.withIdentity({ subject: "ba-other" });

  // Site A (with a room under it) and site B.
  const siteA = (await admin.mutation(api.locations.create, { name: "Site A", kind: "office", code: "SITE-A" })).locationId;
  const roomA = (
    await admin.mutation(api.locations.create, { name: "Room 1", kind: "room", code: "A-ROOM1", parentId: siteA })
  ).locationId;
  const siteB = (await admin.mutation(api.locations.create, { name: "Site B", kind: "office", code: "SITE-B" })).locationId;
  const category = await admin.mutation(api.categories.create, { name: "Laptops", kind: "asset" });
  const makeAsset = (assetTag: string, locationId?: Id<"locations">) =>
    admin.mutation(api.assets.create, {
      assetTag,
      categoryId: category.categoryId,
      name: `Laptop ${assetTag}`,
      condition: "good",
      status: "in_stock",
      serials: [],
      customFields: [],
      ...(locationId ? { locationId } : {}),
    });
  const inA = (await makeAsset("A-001", roomA)).assetId;
  const inB = (await makeAsset("B-001", siteB)).assetId;
  const nowhere = (await makeAsset("X-001")).assetId;
  return {
    t,
    admin,
    other,
    techId: tech.userId,
    invId: inv.userId,
    tech: t.withIdentity({ subject: "ba-tech" }),
    inv: t.withIdentity({ subject: "ba-inv" }),
    siteA,
    roomA,
    siteB,
    categoryId: category.categoryId,
    inA,
    inB,
    nowhere,
  };
}

describe("location-scoped roles (#66)", () => {
  test("a tech scoped to site A only sees site A and the locations under it", async () => {
    const b = await boot();
    await b.admin.mutation(api.companyUsers.setLocationScope, { userId: b.techId, locationIds: [b.siteA] });

    const tags = (rows: Array<{ assetTag: string }>) => rows.map((row) => row.assetTag).sort();
    expect(tags((await b.tech.query(api.assets.list, {})).assets)).toEqual(["A-001"]);
    expect(tags((await b.tech.query(api.assets.search, { query: "" })).assets)).toEqual(["A-001"]);
    expect(tags((await b.tech.query(api.assets.search, { query: "B-001" })).assets)).toEqual([]);
    const page = await b.tech.query(api.assets.listPage, { paginationOpts: { numItems: 10, cursor: null } });
    expect(tags(page.page)).toEqual(["A-001"]);
    expect(page.isDone).toBe(true);
    expect((await b.tech.query(api.assets.statusCounts, {})).counts.in_stock).toBe(1);
    await expect(b.tech.query(api.assets.get, { assetId: b.inB })).rejects.toThrow(/not found/i);
    await expect(b.tech.query(api.assets.get, { assetId: b.nowhere })).rejects.toThrow(/not found/i);
    expect(await b.tech.query(api.assets.getByTag, { assetTag: "B-001" })).toBeNull();
    expect((await b.tech.query(api.assets.get, { assetId: b.inA })).assetTag).toBe("A-001");
    const locations = await b.tech.query(api.locations.list, {});
    expect(locations.locations.map((row) => row.path).sort()).toEqual(["/site-a", "/site-a/room-1"]);
    expect((await b.tech.query(api.scan.identify, { code: "B-001" })).matches).toEqual([]);
    expect((await b.tech.query(api.scan.identify, { code: "LOC:SITE-B" })).matches).toEqual([]);

    const access = await b.tech.query(api.authz.getMyAccess, {});
    expect(access.locationScope).toEqual({ locations: [{ name: "Site A", path: "/site-a" }] });
    // The admin who set it is unaffected.
    expect((await b.admin.query(api.assets.list, {})).assets).toHaveLength(3);
  });

  test("a scoped tech cannot change site B assets but can work in site A", async () => {
    const b = await boot();
    await b.admin.mutation(api.companyUsers.setLocationScope, { userId: b.techId, locationIds: [b.siteA] });

    await expect(b.tech.mutation(api.assets.transferLocation, { assetId: b.inB, toLocationId: b.siteA })).rejects.toThrow(
      /outside the ones you can work in/i,
    );
    await expect(b.tech.mutation(api.assets.transferLocation, { assetId: b.inA, toLocationId: b.siteB })).rejects.toThrow(
      /location you can work in/i,
    );
    await expect(b.tech.mutation(api.custody.assign, { assetId: b.inB, assigneeId: b.techId })).rejects.toThrow(
      /outside the ones you can work in/i,
    );
    await expect(
      b.tech.mutation(api.assets.create, {
        assetTag: "B-002",
        categoryId: b.categoryId,
        name: "New in B",
        condition: "good",
        status: "in_stock",
        serials: [],
        customFields: [],
        locationId: b.siteB,
      }),
    ).rejects.toThrow(/location you can work in/i);
    await expect(
      b.tech.mutation(api.assets.create, {
        assetTag: "X-002",
        categoryId: b.categoryId,
        name: "Unlocated",
        condition: "good",
        status: "in_stock",
        serials: [],
        customFields: [],
      }),
    ).rejects.toThrow(/location you can work in/i);
    await expect(
      b.tech.mutation(api.locations.create, { name: "Room 9", kind: "room", parentId: b.siteB }),
    ).rejects.toThrow(/under a location you can work in/i);

    // Site A work still goes through.
    await b.tech.mutation(api.assets.transferLocation, { assetId: b.inA, toLocationId: b.siteA });
    await b.tech.mutation(api.custody.assign, { assetId: b.inA, assigneeId: b.techId });
    await b.tech.mutation(api.locations.create, { name: "Room 2", kind: "room", parentId: b.siteA });
    const created = await b.tech.mutation(api.assets.create, {
      assetTag: "A-002",
      categoryId: b.categoryId,
      name: "New in A",
      condition: "good",
      status: "in_stock",
      serials: [],
      customFields: [],
      locationId: b.roomA,
    });
    expect(created.assetId).toBeTruthy();

    // Nothing changed in site B.
    const assetB = await b.t.run(async (ctx) => ctx.db.get(b.inB));
    expect(assetB).toMatchObject({ locationId: b.siteB, status: "in_stock" });
  });

  test("scoped stock: moves only in scope, items stocked elsewhere are hidden, company-wide actions refused", async () => {
    const b = await boot();
    const shared = await b.admin.mutation(api.stock.create, { sku: "cable-usbc", name: "USB-C cable" });
    const onlyB = await b.admin.mutation(api.stock.create, { sku: "toner-b", name: "Toner" });
    const fresh = await b.admin.mutation(api.stock.create, { sku: "new-item", name: "Never stocked" });
    await b.admin.mutation(api.stock.move, { stockItemId: shared.stockItemId, movementType: "receipt", quantity: 5, toLocationId: b.roomA });
    await b.admin.mutation(api.stock.move, { stockItemId: shared.stockItemId, movementType: "receipt", quantity: 7, toLocationId: b.siteB });
    await b.admin.mutation(api.stock.move, { stockItemId: onlyB.stockItemId, movementType: "receipt", quantity: 2, toLocationId: b.siteB });
    await b.admin.mutation(api.companyUsers.setLocationScope, { userId: b.invId, locationIds: [b.siteA] });

    const list = await b.inv.query(api.stock.list, {});
    expect(list.items.map((row) => [row.sku, row.onHand]).sort()).toEqual([
      ["CABLE-USBC", 5],
      ["NEW-ITEM", 0],
    ]);
    await expect(b.inv.query(api.stock.get, { stockItemId: onlyB.stockItemId })).rejects.toThrow(/not found/i);
    const detail = await b.inv.query(api.stock.get, { stockItemId: shared.stockItemId });
    expect(detail.balances.map((row) => row.quantity)).toEqual([5]);
    expect(detail.movements).toHaveLength(1);

    await expect(
      b.inv.mutation(api.stock.move, { stockItemId: shared.stockItemId, movementType: "issue", quantity: 1, fromLocationId: b.siteB }),
    ).rejects.toThrow(/outside the locations you can work in/i);
    await expect(
      b.inv.mutation(api.stock.move, {
        stockItemId: shared.stockItemId,
        movementType: "transfer",
        quantity: 1,
        fromLocationId: b.roomA,
        toLocationId: b.siteB,
      }),
    ).rejects.toThrow(/outside the locations you can work in/i);
    await expect(
      b.inv.mutation(api.stock.confirmTransfer, {
        stockItemId: shared.stockItemId,
        fromLocationId: b.siteB,
        toLocationId: b.roomA,
        expectedQuantity: 1,
        actualQuantity: 1,
      }),
    ).rejects.toThrow(/outside the locations you can work in/i);
    await b.inv.mutation(api.stock.move, { stockItemId: shared.stockItemId, movementType: "issue", quantity: 2, fromLocationId: b.roomA });
    await b.inv.mutation(api.stock.move, { stockItemId: fresh.stockItemId, movementType: "receipt", quantity: 3, toLocationId: b.siteA });

    await expect(b.inv.mutation(api.stock.archive, { stockItemId: shared.stockItemId, writeOffRemaining: true })).rejects.toThrow(
      /needs access to all locations/i,
    );
    await expect(b.inv.mutation(api.stock.setReorderPoint, { stockItemId: shared.stockItemId, reorderPoint: 4 })).rejects.toThrow(
      /needs access to all locations/i,
    );
    await expect(b.inv.mutation(api.dataExports.start, { kind: "stock" })).rejects.toThrow(/needs access to all locations/i);
    await expect(b.inv.query(api.imports.previewStock, { csv: "sku,name\nX,Y\n" })).rejects.toThrow(
      /needs access to all locations/i,
    );

    const bQty = await b.t.run(async (ctx) => {
      const rows = await ctx.db.query("stockBalances").withIndex("by_item", (q) => q.eq("stockItemId", shared.stockItemId)).collect();
      return rows.find((row) => row.locationId === b.siteB)?.quantity;
    });
    expect(bQty).toBe(7);
  });

  test("admins are never scoped, an empty list clears a scope, and the change is audited", async () => {
    const b = await boot();
    const ada = await b.t.run(async (ctx) =>
      ctx.db
        .query("users")
        .withIndex("by_better_auth_user_id", (q) => q.eq("betterAuthUserId", "ba-admin"))
        .unique(),
    );
    const saved = await b.admin.mutation(api.companyUsers.setLocationScope, { userId: ada!._id, locationIds: [b.siteA] });
    expect(saved.admin).toBe(true);
    expect((await b.admin.query(api.assets.list, {})).assets).toHaveLength(3);
    expect((await b.admin.query(api.authz.getMyAccess, {})).locationScope).toBeNull();

    await b.admin.mutation(api.companyUsers.setLocationScope, { userId: b.techId, locationIds: [b.siteB] });
    expect((await b.tech.query(api.assets.list, {})).assets.map((row) => row.assetTag)).toEqual(["B-001"]);
    const listed = await b.admin.query(api.companyUsers.listUsers, {});
    expect(listed.users.find((row) => row.id === b.techId)?.locationScope.map((row) => row.name)).toEqual(["Site B"]);

    await b.admin.mutation(api.companyUsers.setLocationScope, { userId: b.techId, locationIds: [] });
    expect((await b.tech.query(api.assets.list, {})).assets).toHaveLength(3);

    const audits = await b.t.run(async (ctx) =>
      (await ctx.db.query("auditEvents").collect()).filter((row) => row.action === "admin.location_scope_set"),
    );
    expect(audits).toHaveLength(3);
    expect(JSON.parse(audits[2]!.beforeJson!)).toEqual({ locations: ["/site-b"] });
    expect(JSON.parse(audits[2]!.afterJson!)).toMatchObject({ locations: [], allLocations: true });
  });

  test("only admins set scopes, and only with their own company's locations", async () => {
    const b = await boot();
    await expect(
      b.tech.mutation(api.companyUsers.setLocationScope, { userId: b.techId, locationIds: [] }),
    ).rejects.toThrow(/Missing permission admin.access/i);
    const foreign = await b.t.run(async (ctx) => {
      const bea = await ctx.db
        .query("users")
        .withIndex("by_better_auth_user_id", (q) => q.eq("betterAuthUserId", "ba-other"))
        .unique();
      const now = Date.now();
      return await ctx.db.insert("locations", {
        tenantId: bea!.tenantId,
        name: "Elsewhere",
        kind: "office",
        path: "Elsewhere",
        isArchived: false,
        createdAt: now,
        updatedAt: now,
      });
    });
    await expect(
      b.admin.mutation(api.companyUsers.setLocationScope, { userId: b.techId, locationIds: [foreign] }),
    ).rejects.toThrow(/Location was not found/i);
    await expect(
      b.other.mutation(api.companyUsers.setLocationScope, { userId: b.techId, locationIds: [] }),
    ).rejects.toThrow(/not found|admin.access/i);
  });

describe("assets and stock at a location (#118)", () => {
  test("contents lists assets and stock here and in nested locations", async () => {
    const b = await boot();
    const item = await b.admin.mutation(api.stock.create, { sku: "dock", name: "Dock" });
    await b.admin.mutation(api.stock.move, { stockItemId: item.stockItemId, movementType: "receipt", quantity: 4, toLocationId: b.roomA });
    await b.admin.mutation(api.stock.move, { stockItemId: item.stockItemId, movementType: "receipt", quantity: 2, toLocationId: b.siteB });

    const siteA = await b.admin.query(api.locations.contents, { locationId: b.siteA });
    expect(siteA.assets.map((row) => row.assetTag)).toEqual(["A-001"]);
    expect(siteA.stock).toMatchObject([{ sku: "DOCK", quantity: 4, locationName: "Room 1" }]);
    const siteB = await b.admin.query(api.locations.contents, { locationId: b.siteB });
    expect(siteB.assets.map((row) => row.assetTag)).toEqual(["B-001"]);
    expect(siteB.stock).toMatchObject([{ sku: "DOCK", quantity: 2 }]);

    // The inventory role sees the stock; a scoped person cannot read other sites.
    const inv = await b.inv.query(api.locations.contents, { locationId: b.siteA });
    expect(inv).toMatchObject({ canStock: true, stock: [{ sku: "DOCK", quantity: 4 }] });
    await b.admin.mutation(api.companyUsers.setLocationScope, { userId: b.techId, locationIds: [b.siteA] });
    await expect(b.tech.query(api.locations.contents, { locationId: b.siteB })).rejects.toThrow(/not found/i);
    await expect(b.other.query(api.locations.contents, { locationId: b.siteA })).rejects.toThrow();
  });

  test("moveToLocation moves several assets as transfers and skips ones already there", async () => {
    const b = await boot();
    const result = await b.admin.mutation(api.assets.moveToLocation, {
      assetIds: [b.inB, b.nowhere, b.inA],
      toLocationId: b.roomA,
    });
    expect(result).toEqual({ moved: 2, alreadyThere: 1 });
    const room = await b.admin.query(api.locations.contents, { locationId: b.roomA });
    expect(room.assets.map((row) => row.assetTag)).toEqual(["A-001", "B-001", "X-001"]);
    const transfers = await b.t.run(async (ctx) => ctx.db.query("assetTransfers").collect());
    expect(transfers).toHaveLength(2);

    await expect(b.admin.mutation(api.assets.moveToLocation, { assetIds: [], toLocationId: b.siteB })).rejects.toThrow(
      /at least one/i,
    );
    // Scoped: an asset outside site A stops the whole move.
    await b.admin.mutation(api.assets.moveToLocation, { assetIds: [b.inB], toLocationId: b.siteB });
    await b.admin.mutation(api.companyUsers.setLocationScope, { userId: b.techId, locationIds: [b.siteA] });
    await expect(
      b.tech.mutation(api.assets.moveToLocation, { assetIds: [b.inA, b.inB], toLocationId: b.siteA }),
    ).rejects.toThrow(/outside the ones you can work in/i);
    expect((await b.t.run(async (ctx) => ctx.db.get(b.inA)))?.locationId).toBe(b.roomA);
  });
});
});
