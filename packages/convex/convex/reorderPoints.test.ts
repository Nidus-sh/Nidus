/// <reference types="vite/client" />
import { DEFAULT_REORDER_POINT, effectiveReorderPoint, stockLevel } from "@itam/shared";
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
const ROLE_GROUPS = {
  inventory: { group: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb", oid: "ffffffff-ffff-4fff-8fff-ffffffffffff" },
  viewer: { group: "cccccccc-cccc-4ccc-8ccc-cccccccccccc", oid: "12121212-1212-4212-8212-121212121212" },
} as const;

const csv = (...lines: string[]) => `${lines.join("\r\n")}\r\n`;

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
  const admin = t.withIdentity({ subject: "ba-admin" });
  const hq = await admin.mutation(api.locations.create, { name: "HQ", kind: "office", code: "HQ-1" });
  return { t, admin, hq };
}

async function signIn(
  t: Awaited<ReturnType<typeof boot>>["t"],
  admin: Awaited<ReturnType<typeof boot>>["admin"],
  role: keyof typeof ROLE_GROUPS,
) {
  const { group, oid } = ROLE_GROUPS[role];
  await admin.mutation(api.authz.upsertGroupMapping, { entraGroupObjectId: group, roleKey: role });
  await t.mutation(internal.authz.applyDirectorySync, {
    betterAuthUserId: `ba-${role}`,
    entraObjectId: oid,
    entraTenantId: TENANT_A,
    displayName: role,
    groupIds: [group],
    source: "graph",
  });
  return t.withIdentity({ subject: `ba-${role}` });
}

describe("stock level helpers", () => {
  test("item value wins, then company default, then 3", () => {
    expect(DEFAULT_REORDER_POINT).toBe(3);
    expect(effectiveReorderPoint(undefined, undefined)).toBe(3);
    expect(effectiveReorderPoint(null, 8)).toBe(8);
    expect(effectiveReorderPoint(0, 8)).toBe(0);
    expect(effectiveReorderPoint(12, 8)).toBe(12);
    // Bad stored values never become a threshold.
    expect(effectiveReorderPoint(-1, 2.5)).toBe(3);
  });

  test("out at zero, low at or below the reorder point", () => {
    expect(stockLevel(0, 5)).toBe("out");
    expect(stockLevel(5, 5)).toBe("low");
    expect(stockLevel(6, 5)).toBe("ok");
    expect(stockLevel(1, 0)).toBe("ok");
    expect(stockLevel(3)).toBe("low");
  });
});

describe("reorder points", () => {
  test("unset items inherit 3, then the company default; an item can override and clear", async () => {
    const { t, admin } = await boot();
    const { stockItemId } = await admin.mutation(api.stock.create, { sku: "CBL-1", name: "Cable" });
    const read = async () => (await admin.query(api.stock.list, {})).items.find((row) => row.sku === "CBL-1")!;

    expect(await read()).toMatchObject({ reorderPoint: null, effectiveReorderPoint: 3 });
    expect((await admin.query(api.stock.list, {})).defaultReorderPoint).toBe(3);

    await admin.mutation(api.stock.setDefaultReorderPoint, { reorderPoint: 10 });
    expect(await read()).toMatchObject({ reorderPoint: null, effectiveReorderPoint: 10 });
    expect(await admin.query(api.alerts.listRules, {})).toMatchObject({ defaultReorderPoint: 10 });

    const saved = await admin.mutation(api.stock.setReorderPoint, { stockItemId, reorderPoint: 0 });
    expect(saved).toEqual({ reorderPoint: 0, effectiveReorderPoint: 0 });
    expect(await admin.query(api.stock.get, { stockItemId })).toMatchObject({
      reorderPoint: 0,
      effectiveReorderPoint: 0,
      defaultReorderPoint: 10,
    });

    await admin.mutation(api.stock.setReorderPoint, { stockItemId, reorderPoint: null });
    expect(await read()).toMatchObject({ reorderPoint: null, effectiveReorderPoint: 10 });

    await admin.mutation(api.stock.setDefaultReorderPoint, { reorderPoint: null });
    expect(await read()).toMatchObject({ reorderPoint: null, effectiveReorderPoint: 3 });

    const audits = await t.run(async (ctx) =>
      (await ctx.db.query("auditEvents").collect())
        .filter((row) => row.action === "stock.item_updated" || row.action === "admin.default_reorder_point_updated")
        .map((row) => [row.action, row.afterJson]),
    );
    expect(audits).toEqual([
      ["admin.default_reorder_point_updated", JSON.stringify({ defaultReorderPoint: 10 })],
      ["stock.item_updated", JSON.stringify({ reorderPoint: 0 })],
      ["stock.item_updated", JSON.stringify({ reorderPoint: null })],
      ["admin.default_reorder_point_updated", JSON.stringify({ defaultReorderPoint: null })],
    ]);
  });

  test("create accepts a reorder point and rejects bad values", async () => {
    const { admin } = await boot();
    const { stockItemId } = await admin.mutation(api.stock.create, { sku: "TONER", name: "Toner", reorderPoint: 6 });
    expect(await admin.query(api.stock.get, { stockItemId })).toMatchObject({ reorderPoint: 6, effectiveReorderPoint: 6 });
    for (const bad of [-1, 1.5, 1_000_001]) {
      await expect(admin.mutation(api.stock.setReorderPoint, { stockItemId, reorderPoint: bad })).rejects.toThrow(
        /Reorder point must be a whole number/,
      );
      await expect(admin.mutation(api.stock.setDefaultReorderPoint, { reorderPoint: bad })).rejects.toThrow(
        /Reorder point must be a whole number/,
      );
    }
    await expect(admin.mutation(api.stock.create, { sku: "BAD", name: "Bad", reorderPoint: -2 })).rejects.toThrow(
      /Reorder point must be a whole number/,
    );
  });

  test("inventory writers set item values; only admins set the company default", async () => {
    const { t, admin } = await boot();
    const { stockItemId } = await admin.mutation(api.stock.create, { sku: "MOUSE", name: "Mouse" });
    const inventory = await signIn(t, admin, "inventory");
    const viewer = await signIn(t, admin, "viewer");

    await inventory.mutation(api.stock.setReorderPoint, { stockItemId, reorderPoint: 4 });
    await expect(inventory.mutation(api.stock.setDefaultReorderPoint, { reorderPoint: 4 })).rejects.toThrow();
    await expect(viewer.mutation(api.stock.setReorderPoint, { stockItemId, reorderPoint: 9 })).rejects.toThrow();
    expect(await viewer.query(api.stock.get, { stockItemId })).toMatchObject({ reorderPoint: 4 });
  });

  test("CSV import sets, keeps, and clears reorder points", async () => {
    const { admin } = await boot();
    const created = await admin.mutation(api.imports.commitStock, {
      csv: csv("sku,name,reorder_point,location,quantity", "PAPER,Paper,20,HQ-1,50", "PAPER,,20,,", "PEN,Pen,,HQ-1,9"),
    });
    expect(created).toMatchObject({ ok: true, created: 2 });
    const points = async () =>
      Object.fromEntries(
        (await admin.query(api.stock.list, {})).items.map((row) => [row.sku, [row.reorderPoint, row.effectiveReorderPoint]]),
      );
    expect(await points()).toEqual({ PAPER: [20, 20], PEN: [null, 3] });

    // Blank keeps the stored value; `default` clears it.
    const updated = await admin.mutation(api.imports.commitStock, {
      csv: csv("sku,reorder_point", "PAPER,default", "PEN,7"),
    });
    expect(updated).toMatchObject({ ok: true, updated: 2 });
    expect(updated.rows.map((row) => row.changes)).toEqual([["reorder point → default"], ["reorder point → 7"]]);
    expect(await points()).toEqual({ PAPER: [null, 3], PEN: [7, 7] });

    const unchanged = await admin.mutation(api.imports.commitStock, { csv: csv("sku,reorder_point", "PAPER,", "PEN,7") });
    expect(unchanged).toMatchObject({ ok: true, unchanged: 2 });

    const bad = await admin.mutation(api.imports.commitStock, {
      csv: csv("sku,reorder_point", "PEN,-1", "PAPER,4", "PAPER,5"),
    });
    expect(bad.ok).toBe(false);
    expect(bad.issues.map((issue) => [issue.row, issue.column])).toEqual([
      [2, "reorder_point"],
      [4, "reorder_point"],
    ]);
    expect(await points()).toEqual({ PAPER: [null, 3], PEN: [7, 7] });
  });

  test("the low-stock alert uses each item's reorder point and skips never-stocked items", async () => {
    const { t, admin, hq } = await boot();
    const receive = async (sku: string, quantity: number, reorderPoint?: number) => {
      const { stockItemId } = await admin.mutation(api.stock.create, {
        sku,
        name: sku,
        ...(reorderPoint !== undefined ? { reorderPoint } : {}),
      });
      if (quantity > 0) {
        await admin.mutation(api.stock.move, {
          stockItemId,
          movementType: "receipt",
          quantity,
          toLocationId: hq.locationId,
        });
      }
      return stockItemId;
    };
    await receive("AAA-LOW-OWN", 8, 10); // own point 10: low
    await receive("BBB-OK-OWN", 2, 0); // own point 0: never low
    await receive("CCC-LOW-DEFAULT", 3); // default 3: low
    await receive("DDD-OK-DEFAULT", 4); // default 3: fine
    await receive("EEE-NEW", 0); // never stocked: skipped
    const emptied = await receive("FFF-OUT", 2);
    await admin.mutation(api.stock.move, {
      stockItemId: emptied,
      movementType: "issue",
      quantity: 2,
      fromLocationId: hq.locationId,
    });

    await admin.mutation(api.alerts.evaluateNow, {});
    const alerts = await t.run(async (ctx) =>
      (await ctx.db.query("notifications").collect()).filter((row) => row.ruleKey === "low_stock"),
    );
    expect(alerts).toHaveLength(1);
    expect(alerts[0]).toMatchObject({
      title: "Low stock",
      severity: "info",
      href: "/inventory",
      body: "1 out of stock: FFF-OUT. 2 at or below the reorder point: AAA-LOW-OWN, CCC-LOW-DEFAULT.",
    });

    // One summary per day.
    await admin.mutation(api.alerts.evaluateNow, {});
    expect(
      await t.run(async (ctx) =>
        (await ctx.db.query("notifications").collect()).filter((row) => row.ruleKey === "low_stock").length,
      ),
    ).toBe(1);
  });
});
