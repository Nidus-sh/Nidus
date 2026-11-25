/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { describe, expect, test } from "vitest";
import { api, internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { peopleSearchText } from "./lib/directoryPeople";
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
const INVENTORY_GROUP = "abababab-abab-4aba-8aba-abababababab";
const ADMIN_OID = "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee";
const INVENTORY_OID = "56565656-5656-4565-8565-565656565657";
const DORA_OID = "d0d0d0d0-d0d0-4d0d-8d0d-d0d0d0d0d0d0";

async function boot(options: { humanApproval?: boolean } = {}) {
  process.env.MICROSOFT_TENANT_ID = TENANT_A;
  process.env.ITAM_BOOTSTRAP_ADMIN_GROUP_ID = ADMIN_GROUP;
  process.env.ITAM_SIGNUP_ENABLED = "true";
  delete process.env.ITAM_EMAIL_API_KEY;
  delete process.env.ITAM_EMAIL_FROM;
  const t = convexTest(schema, modules);
  await t.mutation(api.authz.ensureSystemRoles, {});
  await t.mutation(internal.authz.applyDirectorySync, {
    betterAuthUserId: "ba-admin",
    entraObjectId: ADMIN_OID,
    entraTenantId: TENANT_A,
    displayName: "Ada Admin",
    email: "ada@contoso.example",
    userPrincipalName: "ada@contoso.example",
    groupIds: [ADMIN_GROUP],
    source: "graph",
  });
  const admin = t.withIdentity({ subject: "ba-admin" });
  await admin.mutation(internal.tenants.provision, {
    name: "Northwind",
    slug: "northwind",
    entraDirectoryId: TENANT_B,
    clientId: CLIENT_B,
    clientSecret: "northwind-secret",
  });
  const tenantId = (await admin.query(api.authz.getMyAccess, {})).company?.id as Id<"tenants">;
  if (options.humanApproval === false) {
    await t.run(async (ctx) => {
      await ctx.db.insert("platformTenetOverrides", {
        tenantId,
        settingsJson: JSON.stringify({ discovery: { requireHumanApproval: false } }),
        updatedAt: Date.now(),
      });
    });
  }
  const dora = await t.run(async (ctx) => {
    const now = Date.now();
    return await ctx.db.insert("directoryPeople", {
      tenantId,
      entraObjectId: DORA_OID,
      displayName: "Dora Field",
      mail: "dora@contoso.example",
      userPrincipalName: "dora@contoso.example",
      accountEnabled: true,
      userType: "Member",
      status: "active",
      excluded: false,
      searchText: peopleSearchText({ displayName: "Dora Field", mail: "dora@contoso.example" }),
      lastSyncedAt: now,
      directoryValues: { displayName: "Dora Field" },
      overrides: {},
      createdAt: now,
      updatedAt: now,
    });
  });
  const both = await admin.mutation(api.categories.create, { name: "Laptops", kind: "both" });
  const stockOnly = await admin.mutation(api.categories.create, { name: "Cables", kind: "stock" });
  const cage = await admin.mutation(api.locations.create, { name: "Cage", kind: "room", code: "CAGE" });
  const laptop = await admin.mutation(api.stock.create, {
    sku: "lt-14",
    name: "14in laptop",
    categoryId: both.categoryId,
  });
  await admin.mutation(api.stock.move, {
    stockItemId: laptop.stockItemId,
    movementType: "receipt",
    quantity: 5,
    toLocationId: cage.locationId,
  });
  return { t, admin, tenantId, dora, cage, laptop, stockOnlyCategory: stockOnly.categoryId };
}

type Boot = Awaited<ReturnType<typeof boot>>;

function issue(
  b: Boot,
  asAssets: Array<{ assetTag: string; serial?: string }>,
  extra: { quantity?: number; recipientPersonId?: Id<"directoryPeople">; requestReceipt?: boolean; idempotencyKey?: string } = {},
  client = b.admin,
) {
  return client.mutation(api.stock.move, {
    stockItemId: b.laptop.stockItemId,
    movementType: "issue",
    quantity: extra.quantity ?? asAssets.length,
    fromLocationId: b.cage.locationId,
    ...("recipientPersonId" in extra ? (extra.recipientPersonId ? { recipientPersonId: extra.recipientPersonId } : {}) : { recipientPersonId: b.dora }),
    asAssets,
    ...(extra.requestReceipt ? { requestReceipt: true } : {}),
    ...(extra.idempotencyKey ? { idempotencyKey: extra.idempotencyKey } : {}),
  });
}

async function sync(
  b: Boot,
  devices: Array<{ externalId: string; serialRaw: string; name?: string; manufacturer?: string; model?: string }>,
) {
  return await b.t.mutation(internal.discovery.applySyncBatch, {
    tenantId: b.tenantId,
    provider: "intune",
    seenAt: Date.now(),
    devices: devices.map((device) => ({ name: "Some device", ...device })),
  });
}

async function linkedAsset(b: Boot, externalId: string) {
  return await b.t.run(async (ctx) => {
    const row = await ctx.db
      .query("assetSourceRecords")
      .withIndex("by_company_source_external", (q) =>
        q.eq("tenantId", b.tenantId).eq("source", "intune").eq("externalId", externalId),
      )
      .unique();
    return row?.assetId ?? null;
  });
}

describe("issue stock as assets", () => {
  test("suggests free tags from the SKU", async () => {
    const b = await boot();
    expect(await b.admin.query(api.stock.suggestAssetTags, { stockItemId: b.laptop.stockItemId, count: 2 })).toEqual([
      "LT-14-0001",
      "LT-14-0002",
    ]);
    await issue(b, [{ assetTag: "LT-14-0001", serial: "SN-A" }]);
    expect(await b.admin.query(api.stock.suggestAssetTags, { stockItemId: b.laptop.stockItemId, count: 1 })).toEqual([
      "LT-14-0002",
    ]);
  });

  test("makes one assigned asset per unit and one receipt for all of it", async () => {
    const b = await boot();
    const result = await issue(
      b,
      [
        { assetTag: "LT-14-0001", serial: "SN-A" },
        { assetTag: "LT-14-0002", serial: "SN-B" },
      ],
      { requestReceipt: true },
    );
    expect(result.assetIds).toHaveLength(2);
    expect(result.receiptId).not.toBeNull();
    for (const assetId of result.assetIds) {
      const asset = await b.admin.query(api.assets.get, { assetId });
      expect(asset).toMatchObject({ status: "assigned", name: "14in laptop" });
    }
    const detail = await b.admin.query(api.stock.get, { stockItemId: b.laptop.stockItemId });
    expect(detail).toMatchObject({ tracksAsAssets: true, canIssueAsAssets: true });
    expect(detail.balances[0]?.quantity).toBe(3);
    const row = detail.movements.find((movement) => movement.movementType === "issue");
    expect(row?.assets.map((asset) => asset.assetTag)).toEqual(["LT-14-0001", "LT-14-0002"]);
    const lineCount = await b.t.run(async (ctx) => {
      const receiptId = result.receiptId;
      if (!receiptId) return 0;
      const receipt = await ctx.db.get(receiptId);
      return receipt && "linesJson" in receipt ? (JSON.parse(receipt.linesJson) as unknown[]).length : 0;
    });
    expect(lineCount).toBe(3);
  });

  test("a replay with the same key makes no new assets", async () => {
    const b = await boot();
    const first = await issue(b, [{ assetTag: "LT-14-0001", serial: "SN-A" }], { idempotencyKey: "k-1" });
    const again = await issue(b, [{ assetTag: "LT-14-0001", serial: "SN-A" }], { idempotencyKey: "k-1" });
    expect(again).toMatchObject({ replayed: true, assetIds: first.assetIds });
    expect((await b.admin.query(api.assets.list, {})).assets).toHaveLength(1);
  });

  test("refuses bad requests and writes nothing", async () => {
    const b = await boot();
    await expect(issue(b, [{ assetTag: "X-1" }], { quantity: 2 })).rejects.toThrow(/one asset tag for each unit/i);
    await expect(issue(b, [{ assetTag: "X-1" }], { recipientPersonId: undefined })).rejects.toThrow(/who received/i);
    await expect(
      issue(b, [
        { assetTag: "X-1", serial: "SN-dup" },
        { assetTag: "X-2", serial: "sn dup" },
      ]),
    ).rejects.toThrow(/entered twice/i);
    await issue(b, [{ assetTag: "X-1", serial: "SN-TAKEN" }]);
    // X-1 is now with Dora, so its serial can't be issued again until it is returned.
    await expect(issue(b, [{ assetTag: "X-9", serial: "sn-taken" }])).rejects.toThrow(/X-1 is already assigned/i);

    const cable = await b.admin.mutation(api.stock.create, {
      sku: "hdmi",
      name: "HDMI cable",
      categoryId: b.stockOnlyCategory,
    });
    await b.admin.mutation(api.stock.move, {
      stockItemId: cable.stockItemId,
      movementType: "receipt",
      quantity: 1,
      toLocationId: b.cage.locationId,
    });
    await expect(
      b.admin.mutation(api.stock.move, {
        stockItemId: cable.stockItemId,
        movementType: "issue",
        quantity: 1,
        fromLocationId: b.cage.locationId,
        recipientPersonId: b.dora,
        asAssets: [{ assetTag: "CAB-1" }],
      }),
    ).rejects.toThrow(/isn't tracked as assets/i);

    expect((await b.admin.query(api.assets.list, {})).assets).toHaveLength(1);
    const detail = await b.admin.query(api.stock.get, { stockItemId: b.laptop.stockItemId });
    expect(detail.balances[0]?.quantity).toBe(4);
  });

  test("an Inventory-only person can issue, but not as assets", async () => {
    const b = await boot();
    await b.admin.mutation(api.authz.upsertGroupMapping, { entraGroupObjectId: INVENTORY_GROUP, roleKey: "inventory" });
    await b.t.mutation(internal.authz.applyDirectorySync, {
      betterAuthUserId: "ba-inventory",
      entraObjectId: INVENTORY_OID,
      entraTenantId: TENANT_A,
      displayName: "Ivy Inventory",
      groupIds: [INVENTORY_GROUP],
      source: "graph",
    });
    const ivy = b.t.withIdentity({ subject: "ba-inventory" });
    expect((await ivy.query(api.stock.get, { stockItemId: b.laptop.stockItemId })).canIssueAsAssets).toBe(false);
    await expect(issue(b, [{ assetTag: "IV-1" }], {}, ivy)).rejects.toThrow(/create and assign assets/i);
  });
});

describe("issue assets you already have", () => {
  async function spare(b: Boot, tag: string, serial?: string, status: "in_stock" | "retired" = "in_stock") {
    const { categoryId } = await b.admin.mutation(api.categories.create, { name: `Spare ${tag}`, kind: "asset" });
    const { assetId } = await b.admin.mutation(api.assets.create, {
      assetTag: tag,
      categoryId,
      name: `Spare ${tag}`,
      condition: "good",
      status,
      locationId: b.cage.locationId,
      serials: serial ? [{ serialRaw: serial, isPrimary: true }] : [],
      customFields: [],
    });
    return assetId;
  }

  test("a tag or serial of an existing asset hands that asset over; the rest are new", async () => {
    const b = await boot();
    const byTag = await spare(b, "OLD-1");
    const bySerial = await spare(b, "OLD-2", "SN-OLD-2");
    const result = await issue(
      b,
      [
        { assetTag: "old-1", serial: "SN-ADDED" },
        { assetTag: "LT-14-0001", serial: "sn old 2" },
        { assetTag: "LT-14-0002", serial: "SN-FRESH" },
      ],
      { requestReceipt: true },
    );
    expect(result.assetsCreated).toBe(1);
    expect(result.assetIds.slice(0, 2)).toEqual([byTag, bySerial]);
    for (const assetId of result.assetIds) {
      expect((await b.admin.query(api.assets.get, { assetId })).status).toBe("assigned");
    }
    // The serial typed for OLD-1 is now on it; OLD-2 kept its own tag.
    expect((await b.admin.query(api.assets.get, { assetId: byTag })).serials.map((row) => row.serialRaw)).toContain(
      "SN-ADDED",
    );
    expect((await b.admin.query(api.assets.get, { assetId: bySerial })).assetTag).toBe("OLD-2");
    expect((await b.admin.query(api.assets.list, {})).assets).toHaveLength(3);
    const detail = await b.admin.query(api.stock.get, { stockItemId: b.laptop.stockItemId });
    expect(detail.balances[0]?.quantity).toBe(2);
  });

  test("refuses an existing asset that is held, retired, listed twice, or a serial on another asset", async () => {
    const b = await boot();
    await spare(b, "OLD-1", "SN-ONE");
    await spare(b, "OLD-2", "SN-TWO");
    await spare(b, "GONE-1", undefined, "retired");
    await expect(issue(b, [{ assetTag: "GONE-1" }])).rejects.toThrow(/GONE-1 is retired/i);
    await expect(issue(b, [{ assetTag: "OLD-1", serial: "SN-TWO" }])).rejects.toThrow(/on another asset, not OLD-1/i);
    await expect(
      issue(b, [
        { assetTag: "OLD-1" },
        { assetTag: "LT-14-0001", serial: "SN-ONE" },
      ]),
    ).rejects.toThrow(/OLD-1 is in the list twice/i);
    await issue(b, [{ assetTag: "OLD-1" }]);
    await expect(issue(b, [{ assetTag: "OLD-1" }])).rejects.toThrow(/OLD-1 is already assigned/i);
    const detail = await b.admin.query(api.stock.get, { stockItemId: b.laptop.stockItemId });
    expect(detail.balances[0]?.quantity).toBe(4);
  });
});

describe("discovery links serial matches automatically", () => {
  test("a device seen after the issue links to its asset and fills a blank make and model", async () => {
    const b = await boot();
    const { assetIds } = await issue(b, [{ assetTag: "LT-14-0001", serial: "SN-A" }]);
    const stats = await sync(b, [
      { externalId: "i-1", serialRaw: "sn-a", name: "LT-DORA", manufacturer: "Dell", model: "Latitude 7450" },
    ]);
    expect(stats.assetsCreated).toBe(0);
    expect(await linkedAsset(b, "i-1")).toBe(assetIds[0]);
    const asset = await b.admin.query(api.assets.get, { assetId: assetIds[0]! });
    expect(asset).toMatchObject({ make: "Dell", model: "Latitude 7450", status: "assigned", name: "14in laptop" });
    expect((await b.admin.query(api.discovery.queue, { bucket: "proposed" })).candidates).toEqual([]);
  });

  test("a device discovered before the issue links when the asset is made", async () => {
    const b = await boot();
    await sync(b, [{ externalId: "i-1", serialRaw: "SN-A" }]);
    expect(await linkedAsset(b, "i-1")).toBeNull();
    const { assetIds } = await issue(b, [{ assetTag: "LT-14-0001", serial: "SN-A" }]);
    expect(await linkedAsset(b, "i-1")).toBe(assetIds[0]);
  });

  test("a serial on two assets stays in review", async () => {
    const b = await boot();
    const { categoryId } = await b.admin.mutation(api.categories.create, { name: "Desktops", kind: "asset" });
    for (const tag of ["DUP-1", "DUP-2"]) {
      await b.admin.mutation(api.assets.create, {
        assetTag: tag,
        categoryId,
        name: tag,
        condition: "good",
        status: "in_stock",
        serials: [{ serialRaw: "SN-TWICE", isPrimary: true }],
        customFields: [],
      });
    }
    await sync(b, [{ externalId: "i-2", serialRaw: "SN-TWICE" }]);
    expect(await linkedAsset(b, "i-2")).toBeNull();
    const conflicts = await b.admin.query(api.discovery.queue, { bucket: "conflict" });
    expect(conflicts.candidates.map((row) => row.externalId)).toContain("i-2");
  });

  test("with human approval off, a serial match is linked, not made into a second asset", async () => {
    const b = await boot({ humanApproval: false });
    const { assetIds } = await issue(b, [{ assetTag: "LT-14-0001", serial: "SN-A" }]);
    const stats = await sync(b, [
      { externalId: "i-1", serialRaw: "SN-A" },
      { externalId: "i-new", serialRaw: "SN-NEW" },
    ]);
    expect(await linkedAsset(b, "i-1")).toBe(assetIds[0]);
    expect(stats.assetsCreated).toBe(1);
    expect((await b.admin.query(api.assets.list, {})).assets).toHaveLength(2);
  });
});
