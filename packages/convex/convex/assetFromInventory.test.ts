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
const ADMIN_OID = "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee";
const TECH_OID = "ffffffff-ffff-4fff-8fff-ffffffffffff";

async function boot() {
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
  const { locationId } = await admin.mutation(api.locations.create, { name: "HQ Closet", kind: "room" });
  const { categoryId: bothCategoryId } = await admin.mutation(api.categories.create, {
    name: "Laptops",
    kind: "both",
  });
  const { categoryId: assetCategoryId } = await admin.mutation(api.categories.create, {
    name: "Workstations",
    kind: "asset",
  });
  return { t, admin, locationId, bothCategoryId, assetCategoryId };
}

describe("creating an asset from inventory", () => {
  test("deducts 1 unit when stock is on hand at the chosen location and links the asset", async () => {
    const { admin, locationId, bothCategoryId } = await boot();
    const { stockItemId } = await admin.mutation(api.stock.create, {
      sku: "MBP-14",
      name: "MacBook Pro 14",
      categoryId: bothCategoryId,
      unitCostMinor: 199900,
      unitCurrency: "USD",
    });
    await admin.mutation(api.stock.move, {
      stockItemId,
      movementType: "receipt",
      quantity: 3,
      toLocationId: locationId,
    });

    const created = await admin.mutation(api.assets.create, {
      assetTag: "MBP-14-0001",
      name: "MacBook Pro 14",
      categoryId: bothCategoryId,
      condition: "new",
      status: "in_stock",
      locationId,
      purchaseCostMinor: 199900,
      purchaseCurrency: "USD",
      serials: [],
      customFields: [],
      stockItemId,
    });

    expect(created.stockDeducted).toBe(true);

    const asset = await admin.query(api.assets.get, { assetId: created.assetId });
    expect(asset.stockItem).toEqual({
      id: stockItemId,
      sku: "MBP-14",
      name: "MacBook Pro 14",
    });

    const stock = await admin.query(api.stock.get, { stockItemId });
    expect(stock.balances.find((b) => b.locationId === locationId)?.quantity).toBe(2);
    const issue = stock.movements.find((m) => m.movementType === "issue");
    expect(issue?.quantity).toBe(-1);
    expect(issue?.assets).toEqual([{ id: created.assetId, assetTag: "MBP-14-0001" }]);
  });

  test("does not block when stock is 0 at the chosen location or no location is chosen", async () => {
    const { admin, locationId, assetCategoryId } = await boot();
    const { stockItemId } = await admin.mutation(api.stock.create, {
      sku: "DOCK-TB4",
      name: "Thunderbolt 4 Dock",
    });

    const atZero = await admin.mutation(api.assets.create, {
      assetTag: "DOCK-TB4-0001",
      name: "Thunderbolt 4 Dock",
      categoryId: assetCategoryId,
      condition: "good",
      status: "in_stock",
      locationId,
      serials: [],
      customFields: [],
      stockItemId,
    });
    expect(atZero.stockDeducted).toBe(false);

    const noLocation = await admin.mutation(api.assets.create, {
      assetTag: "DOCK-TB4-0002",
      name: "Thunderbolt 4 Dock",
      categoryId: assetCategoryId,
      condition: "good",
      status: "in_stock",
      serials: [],
      customFields: [],
      stockItemId,
    });
    expect(noLocation.stockDeducted).toBe(false);

    const stock = await admin.query(api.stock.get, { stockItemId });
    expect(stock.balances.find((b) => b.locationId === locationId)?.quantity ?? 0).toBe(0);
    expect(stock.movements).toHaveLength(0);

    const detail = await admin.query(api.assets.get, { assetId: atZero.assetId });
    expect(detail.stockItem?.id).toBe(stockItemId);
  });

  test("rejects an archived inventory item", async () => {
    const { admin, bothCategoryId } = await boot();
    const { stockItemId } = await admin.mutation(api.stock.create, {
      sku: "OLD-LAPTOP",
      name: "Old Laptop",
      categoryId: bothCategoryId,
    });
    await admin.mutation(api.stock.archive, { stockItemId });

    await expect(
      admin.mutation(api.assets.create, {
        assetTag: "OLD-0001",
        name: "Old Laptop",
        categoryId: bothCategoryId,
        condition: "good",
        status: "in_stock",
        serials: [],
        customFields: [],
        stockItemId,
      }),
    ).rejects.toThrow("Archived inventory items cannot be used for a new asset.");
  });

  test("rejects quantity-stock items and allows standalone tagged assets without an inventory item", async () => {
    const { admin, assetCategoryId } = await boot();
    const { categoryId: stockOnlyCategoryId } = await admin.mutation(api.categories.create, {
      name: "Cables",
      kind: "stock",
    });
    const { stockItemId } = await admin.mutation(api.stock.create, {
      sku: "CBL-USB-1M",
      name: "USB-C cable",
      categoryId: stockOnlyCategoryId,
    });

    await expect(
      admin.mutation(api.assets.create, {
        assetTag: "CBL-0001",
        name: "USB-C cable",
        categoryId: assetCategoryId,
        condition: "good",
        status: "in_stock",
        serials: [],
        customFields: [],
        stockItemId,
      }),
    ).rejects.toThrow("Quantity stock items cannot be turned into assets");

    const standalone = await admin.mutation(api.assets.create, {
      assetTag: "PRN-0001",
      name: "Leased Floor 2 Copier",
      categoryId: assetCategoryId,
      condition: "good",
      status: "in_stock",
      serials: [],
      customFields: [],
    });
    expect(standalone.stockDeducted).toBe(false);
    const detail = await admin.query(api.assets.get, { assetId: standalone.assetId });
    expect(detail.stockItem).toBeNull();
  });

  test("tech role can get suggested asset tags and pull from inventory", async () => {
    const { t, admin, locationId, bothCategoryId } = await boot();
    const { stockItemId } = await admin.mutation(api.stock.create, {
      sku: "MON-27",
      name: "27-inch Monitor",
      categoryId: bothCategoryId,
    });
    await admin.mutation(api.stock.move, {
      stockItemId,
      movementType: "receipt",
      quantity: 2,
      toLocationId: locationId,
    });

    await admin.mutation(api.authz.upsertGroupMapping, {
      entraGroupObjectId: TECH_GROUP,
      roleKey: "tech",
    });
    await t.mutation(internal.authz.applyDirectorySync, {
      betterAuthUserId: "ba-tech",
      entraObjectId: TECH_OID,
      entraTenantId: TENANT_A,
      displayName: "Theo Tech",
      email: "theo@contoso.example",
      userPrincipalName: "theo@contoso.example",
      groupIds: [TECH_GROUP],
      source: "graph",
    });
    const tech = t.withIdentity({ subject: "ba-tech" });

    const tags = await tech.query(api.stock.suggestAssetTags, { stockItemId, count: 1 });
    expect(tags).toEqual(["MON-27-0001"]);

    const created = await tech.mutation(api.assets.create, {
      assetTag: tags[0]!,
      name: "27-inch Monitor",
      categoryId: bothCategoryId,
      condition: "good",
      status: "in_stock",
      locationId,
      serials: [],
      customFields: [],
      stockItemId,
    });
    expect(created.stockDeducted).toBe(true);
    const stock = await admin.query(api.stock.get, { stockItemId });
    expect(stock.balances.find((b) => b.locationId === locationId)?.quantity).toBe(1);
  });

  test("issue as assets links stockItemId without double-deducting", async () => {
    const { admin, locationId, bothCategoryId } = await boot();
    const { stockItemId } = await admin.mutation(api.stock.create, {
      sku: "AIR-13",
      name: "MacBook Air 13",
      categoryId: bothCategoryId,
    });
    await admin.mutation(api.stock.move, {
      stockItemId,
      movementType: "receipt",
      quantity: 2,
      toLocationId: locationId,
    });
    const recipientUserId = (await admin.query(api.authz.getMyAccess, {})).user?.id as Id<"users">;
    const moved = await admin.mutation(api.stock.move, {
      stockItemId,
      movementType: "issue",
      quantity: 1,
      fromLocationId: locationId,
      recipientUserId,
      asAssets: [{ assetTag: "AIR-13-0001" }],
    });

    expect(moved.assetIds).toHaveLength(1);
    const stock = await admin.query(api.stock.get, { stockItemId });
    expect(stock.balances.find((b) => b.locationId === locationId)?.quantity).toBe(1);
    const detail = await admin.query(api.assets.get, { assetId: moved.assetIds[0]! });
    expect(detail.stockItem?.id).toBe(stockItemId);
  });

  test("linkInventory connects an existing asset with none, add (+1), pull (-1), lease buyout, and unlink", async () => {
    const { admin, locationId, bothCategoryId, assetCategoryId } = await boot();
    const { stockItemId } = await admin.mutation(api.stock.create, {
      sku: "LT-BUYOUT",
      name: "ThinkPad T14",
      categoryId: bothCategoryId,
    });

    // 1. Leased standalone asset gets bought out, connected to inventory, and +1 added to stock.
    const leased = await admin.mutation(api.assets.create, {
      assetTag: "LT-LEASE-01",
      name: "Leased ThinkPad",
      categoryId: assetCategoryId,
      condition: "good",
      status: "in_stock",
      ownership: "leased",
      locationId,
      serials: [],
      customFields: [],
    });
    const added = await admin.mutation(api.assets.linkInventory, {
      assetId: leased.assetId,
      stockItemId,
      stockAction: "add",
      locationId,
      markOwned: true,
    });
    expect(added).toEqual({ linked: true, stockChanged: "add", markedOwned: true });

    const leasedAfter = await admin.query(api.assets.get, { assetId: leased.assetId });
    expect(leasedAfter.ownership).toBe("owned");
    expect(leasedAfter.stockItem?.id).toBe(stockItemId);
    const stockAfterAdd = await admin.query(api.stock.get, { stockItemId });
    expect(stockAfterAdd.balances.find((b) => b.locationId === locationId)?.quantity).toBe(1);
    expect(stockAfterAdd.movements[0]?.movementType).toBe("receipt");
    expect(stockAfterAdd.movements[0]?.assets).toEqual([{ id: leased.assetId, assetTag: "LT-LEASE-01" }]);

    // 2. Standalone asset added by mistake links and pulls 1 unit from inventory.
    const mistake = await admin.mutation(api.assets.create, {
      assetTag: "LT-MISTAKE-01",
      name: "Standalone ThinkPad",
      categoryId: bothCategoryId,
      condition: "good",
      status: "in_stock",
      locationId,
      serials: [],
      customFields: [],
    });
    const pulled = await admin.mutation(api.assets.linkInventory, {
      assetId: mistake.assetId,
      stockItemId,
      stockAction: "pull",
      locationId,
    });
    expect(pulled).toEqual({ linked: true, stockChanged: "pull", markedOwned: false });
    const stockAfterPull = await admin.query(api.stock.get, { stockItemId });
    expect(stockAfterPull.balances.find((b) => b.locationId === locationId)?.quantity).toBe(0);

    // Pulling again when 0 on hand is refused.
    await expect(
      admin.mutation(api.assets.linkInventory, {
        assetId: mistake.assetId,
        stockItemId,
        stockAction: "pull",
        locationId,
      }),
    ).rejects.toThrow("No stock on hand at that location to pull.");

    // 3. Link-only leaves stock at 0, and unlinking clears stockItemId.
    const linkedOnly = await admin.mutation(api.assets.linkInventory, {
      assetId: mistake.assetId,
      stockItemId,
      stockAction: "none",
    });
    expect(linkedOnly).toEqual({ linked: true, stockChanged: "none", markedOwned: false });

    const unlinked = await admin.mutation(api.assets.linkInventory, {
      assetId: mistake.assetId,
      stockItemId: null,
    });
    expect(unlinked).toEqual({ linked: false, stockChanged: "none", markedOwned: false });
    const mistakeAfter = await admin.query(api.assets.get, { assetId: mistake.assetId });
    expect(mistakeAfter.stockItem).toBeNull();

    // 4. Quantity stock items cannot be linked to assets.
    const { categoryId: stockOnlyCategoryId } = await admin.mutation(api.categories.create, {
      name: "Cables",
      kind: "stock",
    });
    const { stockItemId: cableId } = await admin.mutation(api.stock.create, {
      sku: "CBL-1",
      name: "USB-C cable",
      categoryId: stockOnlyCategoryId,
    });
    await expect(
      admin.mutation(api.assets.linkInventory, {
        assetId: mistake.assetId,
        stockItemId: cableId,
      }),
    ).rejects.toThrow("Quantity stock items cannot be linked to assets");
  });
});
