import { DEFAULT_FEATURES, type CompanyFeature } from "@itam/shared";
import { describe, expect, test } from "vitest";
import { bootTwoCompanies, IDS } from "../test/kit";
import { api, internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import { loadLocationScope } from "./lib/locationScope";
import { receiptInScope } from "./lib/receipts";

/**
 * #168: endpoints that skipped location scope (#66). The tech is scoped to
 * site A; every check pairs an in-scope allow with an out-of-scope deny.
 */
const INVENTORY_GROUP = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";
const INVENTORY_OID = "34343434-3434-4343-8343-343434343434";

async function boot() {
  const kit = await bootTwoCompanies(["invoices", "receipts", "exports", "support", "licenses", "contracts", "loaners"]);
  const { t, admin } = kit;
  const siteA = (await admin.mutation(api.locations.create, { name: "Site A", kind: "office", code: "SITE-A" })).locationId;
  const siteB = (await admin.mutation(api.locations.create, { name: "Site B", kind: "office", code: "SITE-B" })).locationId;
  const category = await admin.mutation(api.categories.create, { name: "Laptops", kind: "asset" });
  const makeAsset = async (assetTag: string, locationId: Id<"locations">) =>
    (
      await admin.mutation(api.assets.create, {
        assetTag,
        categoryId: category.categoryId,
        name: `Laptop ${assetTag}`,
        condition: "good",
        status: "in_stock",
        serials: [],
        customFields: [],
        locationId,
      })
    ).assetId as Id<"assets">;
  const inA = await makeAsset("A-001", siteA);
  const inB = await makeAsset("B-001", siteB);

  await admin.mutation(api.authz.upsertGroupMapping, { entraGroupObjectId: INVENTORY_GROUP, roleKey: "inventory" });
  await t.mutation(internal.authz.applyDirectorySync, {
    betterAuthUserId: "ba-inv",
    entraObjectId: INVENTORY_OID,
    entraTenantId: IDS.TENANT_A,
    displayName: "Ivy Inventory",
    email: "ivy@contoso.example",
    groupIds: [INVENTORY_GROUP],
    source: "graph",
  });
  const techId = await kit.userId("ba-tech");
  const invId = await kit.userId("ba-inv");
  const adminId = await kit.userId("ba-admin");
  await admin.mutation(api.companyUsers.setLocationScope, { userId: techId, locationIds: [siteA] });
  await admin.mutation(api.companyUsers.setLocationScope, { userId: invId, locationIds: [siteA] });
  const tenantId = await t.run(async (ctx) => (await ctx.db.get(inA))!.tenantId);
  return { ...kit, inv: t.withIdentity({ subject: "ba-inv" }), siteA, siteB, inA, inB, techId, adminId, tenantId };
}

describe("location scope on #168 endpoints", () => {
  test("invoices: scoped people see only invoices on their assets, and only those assets", async () => {
    const b = await boot();
    const now = Date.now();
    const [both, onlyB] = await b.t.run(async (ctx) => {
      const invoice = (name: string) =>
        ctx.db.insert("invoices", {
          tenantId: b.tenantId,
          fileName: name,
          contentType: "application/pdf",
          fileKey: `test/${name}`,
          contentSha256: name,
          searchText: name,
          createdAt: now,
        });
      const both = await invoice("both.pdf");
      const onlyB = await invoice("only-b.pdf");
      await ctx.db.insert("invoiceAssetLinks", { tenantId: b.tenantId, invoiceId: both, assetId: b.inA, createdAt: now });
      await ctx.db.insert("invoiceAssetLinks", { tenantId: b.tenantId, invoiceId: both, assetId: b.inB, createdAt: now });
      await ctx.db.insert("invoiceAssetLinks", { tenantId: b.tenantId, invoiceId: onlyB, assetId: b.inB, createdAt: now });
      return [both, onlyB];
    });

    const listed = await b.tech.query(api.invoices.search, { query: "" });
    expect(listed.invoices.map((row) => row.fileName)).toEqual(["both.pdf"]);
    expect(listed.invoices[0]!.assets.map((asset) => asset.assetTag)).toEqual(["A-001"]);
    expect(await b.tech.query(api.invoices.get, { invoiceId: onlyB })).toBeNull();
    expect((await b.tech.query(api.invoices.get, { invoiceId: both }))?.fileName).toBe("both.pdf");
    await expect(b.tech.query(api.invoices.listForAsset, { assetId: b.inB })).rejects.toThrow(/not found/i);
    expect((await b.tech.query(api.invoices.listForAsset, { assetId: b.inA })).invoices).toHaveLength(1);
    await expect(
      b.tech.mutation(api.invoices.setDetails, { invoiceId: onlyB, amountMinor: null, currency: null, invoiceDate: null, vendor: "X" }),
    ).rejects.toThrow(/not found/i);

    // Unscoped people still see everything.
    const all = await b.admin.query(api.invoices.search, { query: "" });
    expect(all.invoices.map((row) => row.fileName).sort()).toEqual(["both.pdf", "only-b.pdf"]);
  });

  test("support: tickets and reviews on out-of-scope assets are hidden", async () => {
    const b = await boot();
    const now = Date.now();
    const ids = await b.t.run(async (ctx) => {
      const ticket = async (number: string, assetId: Id<"assets">) => {
        const ticketId = await ctx.db.insert("tickets", {
          tenantId: b.tenantId,
          freshdeskTicketId: number,
          subject: `Ticket ${number}`,
          status: "open",
          openedAt: now,
          origin: "manual",
          classification: "hardware",
          assetTagsSeen: [],
        });
        await ctx.db.insert("ticketAssetLinks", {
          tenantId: b.tenantId,
          ticketId,
          assetId,
          linkSource: "manual",
          openedAt: now,
          qualifying: true,
          linkedAt: now,
        });
        return ticketId;
      };
      const review = (assetId: Id<"assets">) =>
        ctx.db.insert("reliabilityReviews", {
          tenantId: b.tenantId,
          assetId,
          windowStart: now - 1000,
          windowEnd: now,
          qualifyingTicketCount: 5,
          status: "open",
          openedAt: now,
        });
      return { ticketA: await ticket("1", b.inA), ticketB: await ticket("2", b.inB), reviewA: await review(b.inA), reviewB: await review(b.inB) };
    });

    const overview = await b.tech.query(api.support.overview, {});
    expect(overview.tickets.map((row) => row.external.subject)).toEqual(["Ticket 1"]);
    expect(overview.reviews.map((row) => row.assetTag)).toEqual(["A-001"]);
    await expect(b.tech.query(api.support.getTicket, { ticketId: ids.ticketB })).rejects.toThrow(/not found/i);
    expect((await b.tech.query(api.support.getTicket, { ticketId: ids.ticketA })).external.subject).toBe("Ticket 1");
    await expect(b.tech.query(api.support.getReview, { reviewId: ids.reviewB })).rejects.toThrow(/not found/i);
    expect((await b.tech.query(api.support.getReview, { reviewId: ids.reviewA })).assetTag).toBe("A-001");
    await expect(b.tech.mutation(api.support.dismissReview, { reviewId: ids.reviewB })).rejects.toThrow(/not found/i);
    expect((await b.tech.mutation(api.support.dismissReview, { reviewId: ids.reviewA })).status).toBe("dismissed");
    expect((await b.admin.query(api.support.overview, {})).tickets).toHaveLength(2);
  });

  test("licenses, contracts and loaners follow the asset's location", async () => {
    const b = await boot();
    const now = Date.now();
    const ids = await b.t.run(async (ctx) => {
      const licenseId = await ctx.db.insert("softwareLicenses", {
        tenantId: b.tenantId,
        name: "Office",
        kind: "subscription",
        autoRenews: true,
        isArchived: false,
        createdAt: now,
        updatedAt: now,
      });
      const seat = (assetId: Id<"assets">, holderName: string) =>
        ctx.db.insert("licenseSeats", { tenantId: b.tenantId, licenseId, assetId, holderName, assignedAt: now });
      const contractId = await ctx.db.insert("contracts", {
        tenantId: b.tenantId,
        name: "Support plan",
        kind: "support",
        autoRenews: false,
        isArchived: false,
        createdAt: now,
        updatedAt: now,
      });
      await ctx.db.insert("contractAssets", { tenantId: b.tenantId, contractId, assetId: b.inA, addedAt: now });
      await ctx.db.insert("contractAssets", { tenantId: b.tenantId, contractId, assetId: b.inB, addedAt: now });
      const loan = (assetId: Id<"assets">) =>
        ctx.db.insert("loans", {
          tenantId: b.tenantId,
          assetId,
          userId: b.adminId,
          borrowerName: "Ada Admin",
          startAt: now + 60_000,
          endAt: now + 120_000,
          status: "reserved",
          createdByUserId: b.adminId,
          createdAt: now,
        });
      return { seatA: await seat(b.inA, "A-001"), seatB: await seat(b.inB, "B-001"), loanA: await loan(b.inA), loanB: await loan(b.inB) };
    });

    expect((await b.tech.query(api.licenses.forHolder, { assetId: b.inB })).licenses).toEqual([]);
    expect((await b.tech.query(api.licenses.forHolder, { assetId: b.inA })).licenses).toHaveLength(1);
    await expect(b.tech.mutation(api.licenses.releaseSeat, { seatId: ids.seatB })).rejects.toThrow(/not found/i);
    expect(await b.tech.mutation(api.licenses.releaseSeat, { seatId: ids.seatA })).toEqual({ ok: true });

    expect((await b.tech.query(api.contracts.forAsset, { assetId: b.inB })).contracts).toEqual([]);
    expect((await b.tech.query(api.contracts.forAsset, { assetId: b.inA })).contracts).toHaveLength(1);

    await expect(b.tech.mutation(api.loaners.cancel, { loanId: ids.loanB })).rejects.toThrow(/not found/i);
    expect(await b.tech.mutation(api.loaners.cancel, { loanId: ids.loanA })).toEqual({ ok: true });
  });

  test("stock items are company-wide, so a scoped person cannot create one", async () => {
    const b = await boot();
    await expect(b.inv.mutation(api.stock.create, { sku: "CBL-1", name: "Cable" })).rejects.toThrow(/all locations/i);
    await b.admin.mutation(api.companyUsers.setLocationScope, { userId: await b.userId("ba-inv"), locationIds: [] });
    expect((await b.inv.mutation(api.stock.create, { sku: "CBL-1", name: "Cable" })).stockItemId).toBeTruthy();
  });

  test("export downloads need every location and the exports module", async () => {
    const b = await boot();
    const now = Date.now();
    await b.t.run(async (ctx) => {
      for (const requestedByUserId of [b.techId, b.adminId]) {
        await ctx.db.insert("exportJobs", {
          tenantId: b.tenantId,
          requestedByUserId,
          kind: "assets",
          includeArchived: false,
          status: "ready",
          fileName: "assets.csv",
          createdAt: now,
          expiresAt: now + 86_400_000,
        });
      }
    });
    // The tech asked for it before being scoped; the link is withheld now.
    expect((await b.tech.query(api.dataExports.listMine, {})).jobs.map((job) => job.allowed)).toEqual([false]);
    expect((await b.admin.query(api.dataExports.listMine, {})).jobs.map((job) => job.allowed)).toEqual([true]);
    await b.admin.mutation(api.companyModules.save, {
      enabled: ([...DEFAULT_FEATURES, "invoices", "receipts", "support"] as CompanyFeature[]).filter((feature) => feature !== "exports"),
      distanceUnit: "mi",
      entriesNeedProject: false,
      laborRateMinor: null,
      laborCurrency: null,
    });
    expect((await b.admin.query(api.dataExports.listMine, {})).jobs.map((job) => job.allowed)).toEqual([false]);
  });

  test("receipts: a scoped manager works only on receipts whose items are all in scope", async () => {
    const b = await boot();
    const line = (assetId: Id<"assets">) => ({ kind: "asset", assetId, custodyAssignmentId: "x", assetTag: "", name: "", serial: null, quantity: 1 });
    await b.t.run(async (ctx) => {
      const scope = await loadLocationScope(ctx, {
        user: { _id: b.techId, tenantId: b.tenantId },
        permissions: ["assets.assign"],
      });
      const row = (lines: unknown[]) => ({ tenantId: b.tenantId, linesJson: JSON.stringify(lines) }) as Doc<"staffReceipts">;
      expect(await receiptInScope(ctx, scope, row([line(b.inA)]))).toBe(true);
      expect(await receiptInScope(ctx, scope, row([line(b.inA), line(b.inB)]))).toBe(false);
      expect(await receiptInScope(ctx, { all: true }, row([line(b.inB)]))).toBe(true);
    });
  });
});
