/// <reference types="vite/client" />
import {
  amountToMinor,
  MONTH_END_SECTIONS,
  monthEndCsvColumns,
  monthEndPdf,
  monthEndSummary,
  monthPeriodError,
  monthPeriodLabel,
  monthPeriodRange,
  nextReportRun,
  parseCsv,
  pdfColumnWidths,
  PDF_LINE_CHARS,
  previousMonthPeriod,
  recentMonthPeriods,
  zonedDate,
  zonedToUtc,
  type MonthEndReport,
} from "@itam/shared";
import { convexTest } from "convex-test";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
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
const INVENTORY_GROUP = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const ADMIN_OID = "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee";
const INVENTORY_OID = "ffffffff-ffff-4fff-8fff-ffffffffffff";

const csv = (...lines: string[]) => `${lines.join("\r\n")}\r\n`;
const at = (iso: string) => vi.setSystemTime(new Date(iso));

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
  await admin.mutation(api.categories.create, { name: "Laptops", kind: "asset" });
  await admin.mutation(api.categories.create, { name: "Cables", kind: "stock" });
  await admin.mutation(api.locations.create, { name: "HQ", kind: "office", code: "HQ-1" });
  return { t, admin };
}

type Booted = Awaited<ReturnType<typeof boot>>;

async function ids(t: Booted["t"]) {
  const found = await t.run(async (ctx) => {
    const assets = (await ctx.db.query("assets").collect()).map((asset) => [asset.assetTag, asset._id] as const);
    const user = (await ctx.db.query("users").collect()).find((row) => row.displayName === "Ada Admin")!;
    const item = (await ctx.db.query("stockItems").collect()).find((row) => row.sku === "USB-C")!;
    const hq = (await ctx.db.query("locations").collect()).find((row) => row.code === "HQ-1")!;
    return { assets, userId: user._id, tenantId: user.tenantId, itemId: item._id, hq };
  });
  const tag = (value: string) => found.assets.find(([assetTag]) => assetTag === value)?.[1];
  return { ...found, tag };
}

async function fileText(t: Booted["t"], jobId: Id<"exportJobs">) {
  await t.finishAllScheduledFunctions(vi.runAllTimers);
  const job = await t.run(async (ctx) => await ctx.db.get(jobId));
  expect(job?.status).toBe("ready");
  const bytes = new Uint8Array(
    await t.run(async (ctx) => await (await ctx.storage.get(job!.storageId!))!.arrayBuffer()),
  );
  return { job: job!, bytes, text: new TextDecoder("utf-8", { ignoreBOM: true }).decode(bytes) };
}

/** The CSV as `{ section: rows-as-objects }`. */
function sections(text: string) {
  const parsed = parseCsv(text);
  if (!parsed.ok) throw new Error(parsed.error);
  const [header, ...rows] = parsed.records;
  const out: Record<string, Array<Record<string, string>>> = {};
  for (const row of rows) {
    const record = Object.fromEntries(header!.map((name, i) => [name, row[i] ?? ""]));
    (out[record.section!] ??= []).push(record);
  }
  return { header: header!, out };
}

/** September: two laptops' worth of history and a stocked cable. October: the month reported on. November: later changes. */
async function story() {
  // The test clock never runs backwards, so start before September's events.
  at("2026-09-15T12:00:00Z");
  const booted = await boot();
  const { t, admin } = booted;

  await admin.mutation(api.imports.commitAssets, {
    csv: csv("asset_tag,name,category,location,purchase_cost,currency", "LT-1,Laptop one,Laptops,HQ-1,1000.00,USD"),
  });
  await admin.mutation(api.imports.commitStock, {
    csv: csv("sku,name,unit,category,location,quantity", "USB-C,USB-C cable,each,Cables,HQ-1,10"),
  });
  let refs = await ids(t);
  await admin.mutation(api.custody.assign, { assetId: refs.tag("LT-1")!, assigneeId: refs.userId });
  await admin.mutation(api.stock.setUnitCost, { stockItemId: refs.itemId, unitCostMinor: 250, unitCurrency: "USD" });

  at("2026-10-03T12:00:00Z");
  await admin.mutation(api.imports.commitAssets, {
    csv: csv("asset_tag,name,category,location,purchase_cost,currency", "LT-2,Laptop two,Laptops,HQ-1,500.00,USD"),
  });
  refs = await ids(t);
  await t.run(async (ctx) => {
    const invoiceId = await ctx.db.insert("invoices", {
      tenantId: refs.tenantId,
      invoiceNumber: "INV-1",
      fileName: "inv-1.pdf",
      contentType: "application/pdf",
      fileKey: "test/inv-1",
      contentSha256: "abc",
      amountMinor: 52_500,
      currency: "USD",
      invoiceDate: Date.UTC(2026, 9, 2),
      vendor: "Contoso",
      searchText: "inv-1 contoso",
      createdAt: Date.now(),
    });
    await ctx.db.insert("invoiceAssetLinks", { tenantId: refs.tenantId, invoiceId, assetId: refs.tag("LT-2")!, createdAt: Date.now() });
    await ctx.db.insert("invoiceStockLinks", { tenantId: refs.tenantId, invoiceId, stockItemId: refs.itemId, createdAt: Date.now() });
    // An invoice from another month stays out.
    await ctx.db.insert("invoices", {
      tenantId: refs.tenantId,
      invoiceNumber: "INV-0",
      fileName: "inv-0.pdf",
      contentType: "application/pdf",
      fileKey: "test/inv-0",
      contentSha256: "def",
      invoiceDate: Date.UTC(2026, 8, 30),
      searchText: "inv-0",
      createdAt: Date.now(),
    });
  });

  at("2026-10-05T12:00:00Z");
  await admin.mutation(api.stock.move, { stockItemId: refs.itemId, movementType: "receipt", quantity: 5, toLocationId: refs.hq._id });
  await admin.mutation(api.stock.move, {
    stockItemId: refs.itemId,
    movementType: "issue",
    quantity: 3,
    fromLocationId: refs.hq._id,
    recipientUserId: refs.userId,
    reason: "New starter",
  });

  at("2026-10-20T12:00:00Z");
  await admin.mutation(api.custody.returnToStock, { assetId: refs.tag("LT-1")!, returnCondition: "good" });

  at("2026-11-03T12:00:00Z");
  await admin.mutation(api.stock.move, { stockItemId: refs.itemId, movementType: "issue", quantity: 4, fromLocationId: refs.hq._id });
  await admin.mutation(api.custody.assign, { assetId: refs.tag("LT-2")!, assigneeId: refs.userId });
  await admin.mutation(api.imports.commitAssets, { csv: csv("asset_tag,name,category", "LT-3,Laptop three,Laptops") });

  at("2026-11-10T12:00:00Z");
  return { ...booted, refs };
}

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

describe("month periods", () => {
  test("previous month, ranges, labels, and finished months", () => {
    expect(previousMonthPeriod(Date.UTC(2026, 10, 1, 6))).toBe("2026-10");
    expect(previousMonthPeriod(Date.UTC(2027, 0, 1))).toBe("2026-12");
    expect(monthPeriodRange("2026-02")).toEqual({ start: Date.UTC(2026, 1, 1), end: Date.UTC(2026, 2, 1) });
    expect(monthPeriodLabel("2026-10")).toBe("October 2026");
    const now = Date.UTC(2026, 10, 10);
    expect(monthPeriodError("2026-10", now)).toBeNull();
    expect(monthPeriodError("2026-11", now)).toMatch(/ended/);
    expect(monthPeriodError("2026-13", now)).toMatch(/Choose/);
    expect(recentMonthPeriods(now, 3)).toEqual(["2026-10", "2026-09", "2026-08"]);
    expect(amountToMinor("12.5")).toBe(1250);
    expect(amountToMinor("-3.25")).toBe(-325);
    expect(amountToMinor("")).toBeNull();
  });

  test("PDF columns fit the page and text stays ASCII", () => {
    const widths = pdfColumnWidths(["a", "b", "c"], [["x".repeat(200), "y".repeat(200), "z"]]);
    expect(widths.reduce((sum, width) => sum + width, 0) + 2 * 2).toBeLessThanOrEqual(PDF_LINE_CHARS);
    const report: MonthEndReport = {
      companyName: "Zoë & Co",
      period: "2026-10",
      timeZone: "UTC",
      generatedAt: Date.UTC(2026, 10, 1),
      sections: { invoices: [], received: [], out: [], assets: [], stock: [] },
      truncated: false,
    };
    const pdf = monthEndPdf(report);
    expect(pdf.startsWith("%PDF-1.4")).toBe(true);
    expect(pdf).toContain("Zoe & Co - Month-end report - October 2026");
    expect(/[^\x00-\x7E]/.test(pdf)).toBe(false);
    expect(monthEndSummary(report)[0]).toEqual(["Invoices", "0", "", ""]);
  });
});

describe("company time zone", () => {
  test("months, dates, and schedule times follow the zone, across daylight saving", () => {
    const chicago = "America/Chicago";
    // October 2026 runs from local midnight on the 1st (CDT, UTC-5) to local midnight on Nov 1 (still CDT).
    expect(monthPeriodRange("2026-10", chicago)).toEqual({
      start: Date.UTC(2026, 9, 1, 5),
      end: Date.UTC(2026, 10, 1, 5),
    });
    // November ends after the clocks go back (CST, UTC-6).
    expect(monthPeriodRange("2026-11", chicago).end).toBe(Date.UTC(2026, 11, 1, 6));
    // 03:00 UTC on Nov 1 is still October 31 in Chicago.
    expect(zonedDate(Date.UTC(2026, 10, 1, 3), chicago)).toBe("2026-10-31");
    expect(previousMonthPeriod(Date.UTC(2026, 10, 1, 3), chicago)).toBe("2026-09");
    expect(monthPeriodError("2026-10", Date.UTC(2026, 10, 1, 3), chicago)).toMatch(/ended/);
    expect(monthPeriodError("2026-10", Date.UTC(2026, 10, 1, 5), chicago)).toBeNull();
    // "Monthly on the 1st at 06:00" means 06:00 in Chicago.
    const cadence = { frequency: "monthly" as const, dayOfMonth: 1, hourUtc: 6 };
    expect(nextReportRun(cadence, Date.UTC(2026, 10, 10), chicago)).toBe(Date.UTC(2026, 11, 1, 12));
    expect(nextReportRun({ frequency: "weekly", dayOfWeek: 1, hourUtc: 9 }, Date.UTC(2026, 10, 10), "Asia/Tokyo")).toBe(
      Date.UTC(2026, 10, 16, 0),
    );
    // 02:30 on the spring-forward day does not exist; it lands just after the change.
    expect(zonedToUtc(chicago, 2026, 2, 8, 2, 30)).toBe(Date.UTC(2026, 2, 8, 8, 30));
    expect(recentMonthPeriods(Date.UTC(2026, 10, 1, 3), 1, chicago)).toEqual(["2026-09"]);
  });

  test("admins set it; the report and schedules follow it", async () => {
    const { t, admin, refs } = await story();
    await expect(admin.mutation(api.fiscal.setTimeZone, { timeZone: "Mars/Olympus" })).rejects.toThrow(/time zone/);
    const { scheduleId } = await admin.mutation(api.reportSchedules.create, {
      name: "Month end",
      kind: "month_end",
      format: "csv",
      includeArchived: false,
      frequency: "monthly",
      dayOfMonth: 1,
      hourUtc: 6,
      emailOwner: false,
    });
    expect((await t.run(async (ctx) => await ctx.db.get(scheduleId)))!.nextRunAt).toBe(Date.UTC(2026, 11, 1, 6));

    const saved = await admin.mutation(api.fiscal.setTimeZone, { timeZone: "America/Chicago" });
    expect(saved).toEqual({ timeZone: "America/Chicago", schedulesMoved: 1 });
    expect((await t.run(async (ctx) => await ctx.db.get(scheduleId)))!.nextRunAt).toBe(Date.UTC(2026, 11, 1, 12));
    expect((await admin.query(api.authz.getMyAccess, {}))?.company?.timeZone).toBe("America/Chicago");

    // A receipt late on October 31 in Chicago is November in UTC, but October for this company.
    await t.run(async (ctx) => {
      await ctx.db.insert("stockMovements", {
        tenantId: refs.tenantId,
        stockItemId: refs.itemId,
        movementType: "receipt",
        quantity: 2,
        toLocationId: refs.hq._id,
        actorUserId: refs.userId,
        createdAt: Date.UTC(2026, 10, 1, 3),
      });
    });
    const { jobId } = await admin.mutation(api.dataExports.start, { kind: "month_end", format: "csv", period: "2026-10" });
    const { job, text } = await fileText(t, jobId);
    expect(job.timeZone).toBe("America/Chicago");
    const received = sections(text).out.received!.filter((row) => row.type === "Stock received");
    expect(received.map((row) => [row.date, row.quantity])).toEqual([
      ["2026-10-05", "5"],
      ["2026-10-31", "2"],
    ]);

    // Back to UTC: stored as unset.
    await admin.mutation(api.fiscal.setTimeZone, { timeZone: null });
    expect((await t.run(async (ctx) => await ctx.db.get(refs.tenantId)))!.timeZone).toBeUndefined();
  });
});

describe("month-end report", () => {
  test("lists the month's invoices, what came in, where things went, and what was held at month end", async () => {
    const { t, admin, refs } = await story();
    const { jobId } = await admin.mutation(api.dataExports.start, { kind: "month_end", format: "csv", period: "2026-10" });
    const { job, text } = await fileText(t, jobId);
    expect(job.fileName).toMatch(/-month-end-2026-10\.csv$/);
    const { header, out } = sections(text);
    expect(header).toEqual(monthEndCsvColumns());

    expect(out.invoices).toEqual([
      expect.objectContaining({ invoice_number: "INV-1", vendor: "Contoso", amount: "525.00", currency: "USD", linked_assets: "LT-2", linked_stock: "USB-C" }),
    ]);

    const received = out.received!.map((row) => [row.type, row.reference, row.quantity, row.value]);
    expect(received).toEqual([
      ["Asset added", "LT-2", "1", "500.00"],
      ["Stock received", "USB-C", "5", "12.50"],
      ["Asset returned", "LT-1", "1", "1000.00"],
    ]);
    expect(out.received!.find((row) => row.reference === "LT-2")).toMatchObject({ invoices: "INV-1", location: refs.hq.path });
    expect(out.received!.find((row) => row.reference === "LT-1")).toMatchObject({ from: "Ada Admin" });

    // Only October's issue; November's issue and assignment are after the month.
    expect(out.out).toEqual([
      expect.objectContaining({
        type: "Stock issued",
        reference: "USB-C",
        quantity: "3",
        unit_cost: "2.50",
        value: "7.50",
        currency: "USD",
        from_location: refs.hq.path,
        given_to: "Ada Admin",
        note: "New starter",
      }),
    ]);

    // LT-1 was returned in October and LT-2 assigned only in November: neither was held at month end.
    // LT-3 did not exist yet.
    expect(out.assets!.map((row) => [row.asset_tag, row.held_by, row.cost, row.invoices])).toEqual([
      ["LT-1", "", "1000.00", ""],
      ["LT-2", "", "500.00", "INV-1"],
    ]);

    // 10 imported + 5 received - 3 issued = 12, though 8 are on hand today.
    expect(out.stock).toEqual([
      expect.objectContaining({ sku: "USB-C", location: refs.hq.path, quantity: "12", unit_cost: "2.50", value: "30.00", invoices: "INV-1" }),
    ]);
    const today = await t.run(async (ctx) =>
      (await ctx.db.query("stockBalances").collect()).reduce((sum, row) => sum + row.quantity, 0),
    );
    expect(today).toBe(8);

    // September shows LT-1 held by Ada at month end.
    const september = await admin.mutation(api.dataExports.start, { kind: "month_end", format: "csv", period: "2026-09" });
    const sep = sections((await fileText(t, september.jobId)).text).out;
    expect(sep.assets!.map((row) => [row.asset_tag, row.held_by])).toEqual([["LT-1", "Ada Admin"]]);
    expect(sep.stock!.map((row) => row.quantity)).toEqual(["10"]);

    // Generation is audited with the month.
    const audits = await t.run(async (ctx) =>
      (await ctx.db.query("auditEvents").collect()).filter((row) => row.action === "export.requested" && row.entityId === jobId),
    );
    expect(JSON.parse(audits[0]!.metadataJson!)).toMatchObject({ kind: "month_end", period: "2026-10" });
  });

  test("Excel has a summary and one sheet per section; PDF is printable", async () => {
    const { t, admin } = await story();
    const xlsx = await admin.mutation(api.dataExports.start, { kind: "month_end", format: "xlsx", period: "2026-10" });
    const book = await fileText(t, xlsx.jobId);
    expect([...book.bytes.slice(0, 2)]).toEqual([0x50, 0x4b]);
    for (let n = 1; n <= 6; n += 1) expect(book.text).toContain(`xl/worksheets/sheet${n}.xml`);
    expect(book.text).toContain(`name="${MONTH_END_SECTIONS.assets.title}"`);

    const pdf = await admin.mutation(api.dataExports.start, { kind: "month_end", format: "pdf", period: "2026-10" });
    const doc = await fileText(t, pdf.jobId);
    expect(doc.text.startsWith("%PDF-1.4")).toBe(true);
    expect(doc.text).toContain("Month-end report - October 2026");
    expect(doc.text).toContain("Stock issued");
    expect(doc.job.fileName).toMatch(/\.pdf$/);
  });

  test("needs a finished month, a supported format, and admin-level access", async () => {
    at("2026-11-10T12:00:00Z");
    const { t, admin } = await boot();
    await expect(admin.mutation(api.dataExports.start, { kind: "month_end", format: "csv" })).rejects.toThrow(/Choose a month/);
    await expect(
      admin.mutation(api.dataExports.start, { kind: "month_end", format: "csv", period: "2026-11" }),
    ).rejects.toThrow(/ended/);
    await expect(admin.mutation(api.dataExports.start, { kind: "assets", format: "pdf" })).rejects.toThrow(/cannot be exported/);

    await admin.mutation(api.authz.upsertGroupMapping, { entraGroupObjectId: INVENTORY_GROUP, roleKey: "inventory" });
    await t.mutation(internal.authz.applyDirectorySync, {
      betterAuthUserId: "ba-inventory",
      entraObjectId: INVENTORY_OID,
      entraTenantId: TENANT_A,
      displayName: "Ivy Inventory",
      groupIds: [INVENTORY_GROUP],
      source: "graph",
    });
    const inventory = t.withIdentity({ subject: "ba-inventory" });
    await expect(
      inventory.mutation(api.dataExports.start, { kind: "month_end", format: "csv", period: "2026-10" }),
    ).rejects.toThrow(/cannot export/);
  });

  test("a monthly schedule on the 1st reports on the month before", async () => {
    const { t, admin } = await story();
    const base = {
      name: "Month end",
      kind: "month_end" as const,
      format: "xlsx" as const,
      includeArchived: false,
      hourUtc: 6,
      emailOwner: false,
    };
    await expect(admin.mutation(api.reportSchedules.create, { ...base, frequency: "weekly", dayOfWeek: 1 })).rejects.toThrow(
      /runs monthly/,
    );
    const { scheduleId } = await admin.mutation(api.reportSchedules.create, { ...base, frequency: "monthly", dayOfMonth: 1 });
    const schedule = await t.run(async (ctx) => await ctx.db.get(scheduleId));
    expect(schedule!.nextRunAt).toBe(Date.UTC(2026, 11, 1, 6));

    at("2026-12-01T06:05:00Z");
    await t.mutation(internal.reportSchedules.runDue, {});
    const job = await t.run(async (ctx) => (await ctx.db.query("exportJobs").collect()).find((row) => row.scheduleId === scheduleId));
    expect(job).toMatchObject({ kind: "month_end", period: "2026-11", format: "xlsx" });
    await t.finishAllScheduledFunctions(vi.runAllTimers);
    const inbox = await t.run(async (ctx) => (await ctx.db.query("notifications").collect()).map((row) => row.body));
    expect(inbox.some((body) => body.startsWith("November 2026:"))).toBe(true);
  });
});
