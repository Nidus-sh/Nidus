/// <reference types="vite/client" />
import { tenantFilePrefix } from "@itam/shared";
import { convexTest } from "convex-test";
import { afterEach, beforeEach, describe, expect, test } from "vitest";
import { api, internal } from "./_generated/api";
import schema from "./schema";

const modules = import.meta.glob(["./**/*.ts", "!./**/*.test.ts", "!./auth.ts", "!./auth.config.ts", "!./convex.config.ts", "!./http.ts", "!./entra.ts"]);

const TENANT_A = "11111111-1111-4111-8111-111111111111";
const ADMIN_GROUP = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const ADMIN_OID = "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee";
const csv = (...lines: string[]) => `${lines.join("\r\n")}\r\n`;

beforeEach(() => {
  process.env.ITAM_LOCAL_DEV_BYPASS = "true";
  process.env.SITE_URL = "http://127.0.0.1:43123";
});

afterEach(() => {
  delete process.env.ITAM_LOCAL_DEV_BYPASS;
  delete process.env.SITE_URL;
});

async function company() {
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
  await admin.mutation(api.categories.create, { name: "Laptops", kind: "asset" });
  await admin.mutation(api.categories.create, { name: "Cables", kind: "stock" });
  const { locationId } = await admin.mutation(api.locations.create, { name: "HQ", kind: "office", code: "HQ-1" });
  await admin.mutation(api.imports.commitAssets, {
    csv: csv(
      "asset_tag,name,category,make,model,purchase_date,purchase_cost,currency,vendor",
      "LT-1,Laptop one,Laptops,Dell,Latitude 7450,2026-09-01,1500.00,USD,CDW",
      "LT-2,Laptop two,Laptops,Dell,Latitude 7450,2026-09-03,1500.00,USD,CDW",
      "LT-3,Laptop three,Laptops,Apple,MacBook Air,2026-09-02,1199.00,USD,Apple Business",
      "LT-4,Laptop four,Laptops,Dell,Latitude 7450,2026-10-20,1550.00,USD,CDW",
      "LT-5,No cost,Laptops,,,,,,",
    ),
  });
  await admin.mutation(api.imports.commitStock, {
    csv: csv("sku,name,unit,category", "CBL-USBC-1M,USB-C cable,each,Cables", "WIDGET-9,Widget,each,Cables"),
  });
  const { tenantId, items } = await t.run(async (ctx) => ({
    tenantId: (await ctx.db.query("tenants").first())!._id,
    items: await ctx.db.query("stockItems").collect(),
  }));
  const cable = items.find((item) => item.sku === "CBL-USBC-1M")!;
  const widget = items.find((item) => item.sku === "WIDGET-9")!;
  await admin.mutation(api.stock.move, { stockItemId: cable._id, movementType: "receipt", quantity: 10, toLocationId: locationId });
  await admin.mutation(api.stock.move, { stockItemId: cable._id, movementType: "receipt", quantity: 5, toLocationId: locationId });
  await admin.mutation(api.stock.move, { stockItemId: widget._id, movementType: "receipt", quantity: 3, toLocationId: locationId });
  const slug = await t.run(async (ctx) => (await ctx.db.get(tenantId))!.slug);
  return { t, tenantId, slug, cable, widget };
}

describe("dev seed invoices", () => {
  test("invoices match the assets and stock receipts they cover", async () => {
    const { t, slug, cable, widget } = await company();
    expect(await t.mutation(internal.devSeedInvoices.priceStock, { slug })).toEqual({ priced: 2 });
    const priced = await t.run(async (ctx) => await ctx.db.get(cable._id));
    expect(priced).toMatchObject({ unitCostMinor: 1299, unitCurrency: "USD" });

    const { plans } = await t.query(internal.devSeedInvoices.plan, { slug });
    const assetPlans = plans.filter((plan) => plan.assetIds.length > 0);
    // LT-1 and LT-2 share a CDW invoice (same week); LT-3 is Apple; LT-4 is a later CDW order; LT-5 has no purchase.
    expect(assetPlans.map((plan) => [plan.vendor, plan.assetIds.length])).toEqual([
      ["CDW", 2],
      ["Apple Business", 1],
      ["CDW", 1],
    ]);
    expect(assetPlans[0]!.lines).toEqual([
      { description: "Dell Latitude 7450", detail: "Serials: LT-1, LT-2", qty: 2, unitMinor: 150000 },
    ]);
    expect(assetPlans[0]!.date).toBe(Date.UTC(2026, 8, 1));

    // All receipts happened today: one Amazon order for cables, one for the widget's vendor.
    const stockPlans = plans.filter((plan) => plan.stockItemIds.length > 0);
    const lines = stockPlans.flatMap((plan) => plan.lines.map((line) => [plan.vendor, line.detail, line.qty, line.unitMinor]));
    expect(lines).toContainEqual(["Amazon Business", "SKU CBL-USBC-1M", 15, 1299]);
    const widgetLine = lines.find((line) => line[1] === "SKU WIDGET-9")!;
    expect(widgetLine[2]).toBe(3);
    expect(widgetLine[3]).toBe((await t.run(async (ctx) => await ctx.db.get(widget._id)))!.unitCostMinor);

    // Numbers are stable across runs.
    const again = await t.query(internal.devSeedInvoices.plan, { slug });
    expect(again.plans.map((plan) => plan.number)).toEqual(plans.map((plan) => plan.number));
  });

  test("an inserted invoice carries its amount, date, vendor and links, and is not repeated", async () => {
    const { t, tenantId, slug } = await company();
    const { plans } = await t.query(internal.devSeedInvoices.plan, { slug });
    const plan = plans.find((row) => row.assetIds.length === 2)!;
    const args = {
      companyId: tenantId,
      invoiceNumber: plan.number,
      fileName: `CDW_Invoice_${plan.number}.pdf`,
      fileKey: `${tenantFilePrefix(tenantId)}invoice/test.pdf`,
      sha256: "a".repeat(64),
      vendor: plan.vendor,
      invoiceDate: plan.date,
      amountMinor: 318_750,
      createdAt: plan.uploadedAt,
      assetIds: plan.assetIds,
      stockItemIds: [],
      receiptIds: [],
    };
    expect(await t.mutation(internal.devSeedInvoices.insert, args)).toEqual({ skipped: false });
    expect(await t.mutation(internal.devSeedInvoices.insert, args)).toEqual({ skipped: true });
    const stored = await t.run(async (ctx) => ({
      invoices: await ctx.db.query("invoices").collect(),
      links: await ctx.db.query("invoiceAssetLinks").collect(),
    }));
    expect(stored.invoices).toHaveLength(1);
    expect(stored.invoices[0]).toMatchObject({ vendor: "CDW", amountMinor: 318_750, currency: "USD", invoiceDate: Date.UTC(2026, 8, 1) });
    expect(stored.links).toHaveLength(2);
    // Those assets are covered now, so the next plan leaves them out.
    const next = await t.query(internal.devSeedInvoices.plan, { slug });
    expect(next.plans.some((row) => row.number === plan.number)).toBe(false);
  });

  test("refuses to run without the dev bypass (prod)", async () => {
    const { t, slug } = await company();
    delete process.env.ITAM_LOCAL_DEV_BYPASS;
    await expect(t.query(internal.devSeedInvoices.plan, { slug })).rejects.toThrow(/dev deployment/);
    await expect(t.mutation(internal.devSeedInvoices.priceStock, { slug })).rejects.toThrow(/dev deployment/);
  });
});
