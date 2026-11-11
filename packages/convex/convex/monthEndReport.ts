/**
 * Month-end report (#72): the rows behind one finished month. It runs as an
 * ordinary export job (dataExports.ts), so it is permission-checked, audited,
 * listed in the person's exports and kept for the same 7 days, and it can be
 * scheduled monthly (#71); a scheduled run covers the month before the run.
 *
 * The month and every date follow the company time zone stored on the job
 * when it was queued (UTC when none is set).
 *
 * Each section is read in pages, one query per page, so a large company never
 * hits a single query's read limit. Formatting lives in shared monthEnd.ts.
 *
 * As-of rules (also in DECISIONS.md):
 * - Stock on hand at month end = today's balances with every later movement undone.
 * - An asset's holder at month end comes from custody history; its location
 *   from transfer history. When an asset has no history and has not changed
 *   since the month ended, today's value is used. Otherwise it is left blank.
 * - Costs and invoice links are today's: Nidus keeps no cost history.
 */

import {
  EXPORT_MAX_ROWS,
  effectiveTimeZone,
  emptyMonthEndRows,
  minorToAmount,
  MONTH_END_SECTION_KEYS,
  monthEndCsv,
  monthEndPdf,
  monthEndRowCount,
  monthEndXlsx,
  monthPeriodRange,
  STOCK_MOVEMENT_TYPES,
  XLSX_CONTENT_TYPE,
  zonedDate,
  type MonthEndRows,
  type MonthEndSectionKey,
  type StockMovementType,
} from "@itam/shared";
import { paginationOptsValidator } from "convex/server";
import { v } from "convex/values";
import { internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import { internalQuery, type ActionCtx, type QueryCtx } from "./_generated/server";
import { stockMovementType } from "./validators";

type Section = Partial<Record<MonthEndSectionKey, string[][]>>;
type Page = { rows: Section; isDone: boolean; continueCursor: string };

const INVOICE_PAGE = 100;
const MOVEMENT_PAGE = 200;
const ASSET_PAGE = 40;
const STOCK_PAGE = 40;
/** Later movements one stock item may undo. Past this the item is marked approximate. */
const STOCK_UNDO_LIMIT = 5000;

/* ---------------------------------- lookups ---------------------------------- */

/** Per-page cache of the names rows point at. Every hit is checked against the company. */
class Names {
  private readonly cache = new Map<string, unknown>();
  constructor(
    private readonly ctx: QueryCtx,
    private readonly tenantId: Id<"tenants">,
  ) {}

  private async get<T extends "categories" | "locations" | "users" | "directoryPeople" | "stockItems" | "invoices" | "assets">(
    id: Id<T>,
  ) {
    if (!this.cache.has(id)) {
      const doc = await this.ctx.db.get(id);
      this.cache.set(id, doc && doc.tenantId === this.tenantId ? doc : null);
    }
    return this.cache.get(id) as Doc<T> | null;
  }

  async location(id: Id<"locations"> | undefined) {
    return id ? ((await this.get(id))?.path ?? "") : "";
  }

  async category(id: Id<"categories"> | undefined) {
    return id ? ((await this.get(id))?.name ?? "") : "";
  }

  async userName(id: Id<"users"> | undefined) {
    return id ? ((await this.get(id))?.displayName ?? "") : "";
  }

  async stockItem(id: Id<"stockItems">) {
    return await this.get(id);
  }

  async asset(id: Id<"assets">) {
    return await this.get(id);
  }

  /** Account holder first, else the directory-only person (#65). */
  async holder(userId: Id<"users"> | undefined, personId: Id<"directoryPeople"> | undefined) {
    const user = userId ? await this.get(userId) : null;
    if (user) return { name: user.displayName, email: user.email ?? "" };
    const person = personId ? await this.get(personId) : null;
    return person ? { name: person.displayName, email: person.mail ?? person.userPrincipalName ?? "" } : { name: "", email: "" };
  }

  private invoiceRef(invoice: Doc<"invoices">) {
    return invoice.invoiceNumber ?? invoice.fileName;
  }

  async assetInvoices(assetId: Id<"assets">) {
    const links = await this.ctx.db
      .query("invoiceAssetLinks")
      .withIndex("by_company_and_asset", (q) => q.eq("tenantId", this.tenantId).eq("assetId", assetId))
      .take(20);
    return await this.invoiceRefs(links.map((link) => link.invoiceId));
  }

  async stockInvoices(stockItemId: Id<"stockItems">) {
    const key = `stock-invoices:${stockItemId}`;
    if (!this.cache.has(key)) {
      const links = await this.ctx.db
        .query("invoiceStockLinks")
        .withIndex("by_company_and_stock", (q) => q.eq("tenantId", this.tenantId).eq("stockItemId", stockItemId))
        .take(20);
      this.cache.set(key, await this.invoiceRefs(links.map((link) => link.invoiceId)));
    }
    return this.cache.get(key) as string;
  }

  private async invoiceRefs(ids: Id<"invoices">[]) {
    const refs: string[] = [];
    for (const id of ids) {
      const invoice = await this.get(id);
      if (invoice && !refs.includes(this.invoiceRef(invoice))) refs.push(this.invoiceRef(invoice));
    }
    return refs.join("; ");
  }
}

/** A date column in the company's zone. Invoice and purchase dates are calendar dates stored at UTC midnight. */
const calendarDay = (ms: number | undefined) => (ms === undefined ? "" : zonedDate(ms, "UTC"));
const money = (minor: number | undefined) => (minor === undefined ? "" : minorToAmount(minor));
const times = (minor: number | undefined, quantity: number) => (minor === undefined ? "" : minorToAmount(minor * quantity));

async function loadJob(ctx: QueryCtx, jobId: Id<"exportJobs">) {
  const job = await ctx.db.get(jobId);
  if (!job || job.kind !== "month_end" || !job.period) return null;
  const timeZone = effectiveTimeZone(job.timeZone);
  const day = (ms: number) => zonedDate(ms, timeZone);
  return { job, day, ...monthPeriodRange(job.period, timeZone) };
}

const empty: Page = { rows: {}, isDone: true, continueCursor: "" };

/* ---------------------------------- invoices --------------------------------- */

export const invoicesPage = internalQuery({
  args: { jobId: v.id("exportJobs"), paginationOpts: paginationOptsValidator },
  handler: async (ctx, args): Promise<Page> => {
    const loaded = await loadJob(ctx, args.jobId);
    if (!loaded) return empty;
    const { job, day } = loaded;
    const result = await ctx.db
      .query("invoices")
      .withIndex("by_company", (q) => q.eq("tenantId", job.tenantId))
      .paginate(args.paginationOpts);
    const names = new Names(ctx, job.tenantId);
    const rows: string[][] = [];
    for (const invoice of result.page) {
      // The printed date is a calendar date (stored at UTC midnight); the upload time is read in the company zone.
      const month = invoice.invoiceDate !== undefined ? calendarDay(invoice.invoiceDate) : day(invoice.createdAt);
      if (month.slice(0, 7) !== job.period) continue;
      const assetLinks = await ctx.db
        .query("invoiceAssetLinks")
        .withIndex("by_company_and_invoice", (q) => q.eq("tenantId", job.tenantId).eq("invoiceId", invoice._id))
        .take(200);
      const stockLinks = await ctx.db
        .query("invoiceStockLinks")
        .withIndex("by_company_and_invoice", (q) => q.eq("tenantId", job.tenantId).eq("invoiceId", invoice._id))
        .take(200);
      const tags: string[] = [];
      for (const link of assetLinks) {
        const asset = await names.asset(link.assetId);
        if (asset) tags.push(asset.assetTag);
      }
      const skus: string[] = [];
      for (const link of stockLinks) {
        const item = await names.stockItem(link.stockItemId);
        if (item) skus.push(item.sku);
      }
      rows.push([
        invoice.invoiceNumber ?? "",
        calendarDay(invoice.invoiceDate),
        invoice.vendor ?? "",
        money(invoice.amountMinor),
        invoice.amountMinor === undefined ? "" : (invoice.currency ?? ""),
        tags.sort().join("; "),
        skus.sort().join("; "),
        invoice.fileName,
      ]);
    }
    return { rows: { invoices: rows }, isDone: result.isDone, continueCursor: result.continueCursor };
  },
});

/* ------------------------------- stock movements ------------------------------ */

const MOVEMENT_LABELS: Record<StockMovementType, { in: string; out: string }> = {
  receipt: { in: "Stock received", out: "Stock received" },
  return: { in: "Stock returned", out: "Stock returned" },
  issue: { in: "Stock issued", out: "Stock issued" },
  transfer: { in: "Stock moved", out: "Stock moved" },
  adjustment: { in: "Stock adjusted up", out: "Stock written off" },
  count: { in: "Stock count gain", out: "Stock count loss" },
};

export const movementsPage = internalQuery({
  args: { jobId: v.id("exportJobs"), movementType: stockMovementType, paginationOpts: paginationOptsValidator },
  handler: async (ctx, args): Promise<Page> => {
    const loaded = await loadJob(ctx, args.jobId);
    if (!loaded) return empty;
    const { job, day, start, end } = loaded;
    const result = await ctx.db
      .query("stockMovements")
      .withIndex("by_company_type_created", (q) =>
        q.eq("tenantId", job.tenantId).eq("movementType", args.movementType).gte("createdAt", start).lt("createdAt", end),
      )
      .paginate(args.paginationOpts);
    const names = new Names(ctx, job.tenantId);
    const received: string[][] = [];
    const out: string[][] = [];
    for (const move of result.page) {
      if (move.quantity === 0) continue;
      const item = await names.stockItem(move.stockItemId);
      if (!item) continue;
      const quantity = Math.abs(move.quantity);
      const cost = [
        String(quantity),
        money(item.unitCostMinor),
        times(item.unitCostMinor, quantity),
        item.unitCostMinor === undefined ? "" : (item.unitCurrency ?? ""),
      ];
      const by = await names.userName(move.actorUserId);
      const coming =
        move.movementType === "receipt" ||
        move.movementType === "return" ||
        ((move.movementType === "adjustment" || move.movementType === "count") && move.quantity > 0);
      if (coming) {
        received.push([
          day(move.createdAt),
          MOVEMENT_LABELS[move.movementType].in,
          item.sku,
          item.name,
          ...cost,
          await names.location(move.toLocationId),
          "",
          await names.stockInvoices(item._id),
          by,
          move.reason ?? "",
        ]);
        continue;
      }
      const recipient = await names.holder(move.recipientUserId, move.recipientPersonId);
      // An adjustment or count records its location as the destination, even when it removes stock.
      const from = move.movementType === "adjustment" || move.movementType === "count" ? move.toLocationId : move.fromLocationId;
      out.push([
        day(move.createdAt),
        MOVEMENT_LABELS[move.movementType].out,
        item.sku,
        item.name,
        ...cost,
        await names.location(from),
        move.movementType === "transfer" ? await names.location(move.toLocationId) : "",
        recipient.name,
        recipient.email,
        by,
        move.reason ?? "",
      ]);
    }
    return { rows: { received, out }, isDone: result.isDone, continueCursor: result.continueCursor };
  },
});

/* ----------------------------------- assets ---------------------------------- */

type Located = { id: Id<"locations"> | undefined; current: boolean };

/** Where the asset was at `at`: from transfer history, else today's location. */
function locationAt(asset: Doc<"assets">, transfers: Doc<"assetTransfers">[], at: number): Located {
  let before: Doc<"assetTransfers"> | null = null;
  let after: Doc<"assetTransfers"> | null = null;
  for (const transfer of transfers) {
    if (transfer.createdAt < at) {
      if (!before || transfer.createdAt > before.createdAt) before = transfer;
    } else if (!after || transfer.createdAt < after.createdAt) {
      after = transfer;
    }
  }
  if (before) return { id: before.toLocationId, current: false };
  if (after?.fromLocationId) return { id: after.fromLocationId, current: false };
  return { id: asset.locationId, current: true };
}

/** The custody row open at `at` (assigned before it, not returned by then). */
function custodyAt(custody: Doc<"custodyAssignments">[], at: number) {
  let open: Doc<"custodyAssignments"> | null = null;
  for (const row of custody) {
    if (row.status === "cancelled" || row.assignedAt >= at) continue;
    if (row.returnedAt !== undefined && row.returnedAt < at) continue;
    if (!open || row.assignedAt > open.assignedAt) open = row;
  }
  return open;
}

export const assetsPage = internalQuery({
  args: { jobId: v.id("exportJobs"), paginationOpts: paginationOptsValidator },
  handler: async (ctx, args): Promise<Page> => {
    const loaded = await loadJob(ctx, args.jobId);
    if (!loaded) return empty;
    const { job, day, start, end } = loaded;
    const result = await ctx.db
      .query("assets")
      .withIndex("by_company_and_tag", (q) => q.eq("tenantId", job.tenantId))
      .paginate(args.paginationOpts);
    const names = new Names(ctx, job.tenantId);
    const received: string[][] = [];
    const out: string[][] = [];
    const held: string[][] = [];
    const inMonth = (ms: number | undefined) => ms !== undefined && ms >= start && ms < end;

    for (const asset of result.page) {
      if (asset.createdAt >= end) continue;
      const archivedAt = asset.isArchived ? (asset.archivedAt ?? asset.updatedAt) : undefined;
      if (archivedAt !== undefined && archivedAt < start) continue;

      const custody = (
        await ctx.db
          .query("custodyAssignments")
          .withIndex("by_asset", (q) => q.eq("assetId", asset._id))
          .take(200)
      ).filter((row) => row.tenantId === job.tenantId);
      const transfers = (
        await ctx.db
          .query("assetTransfers")
          .withIndex("by_asset", (q) => q.eq("assetId", asset._id))
          .take(200)
      ).filter((row) => row.tenantId === job.tenantId);
      const invoices = await names.assetInvoices(asset._id);
      const currency = asset.purchaseCostMinor === undefined ? "" : (asset.purchaseCurrency ?? "");
      const cost = ["1", money(asset.purchaseCostMinor), money(asset.purchaseCostMinor), currency];
      const placeAt = async (at: number) => await names.location(locationAt(asset, transfers, at).id);

      if (inMonth(asset.createdAt)) {
        received.push([
          day(asset.createdAt),
          "Asset added",
          asset.assetTag,
          asset.name,
          ...cost,
          await placeAt(asset.createdAt + 1),
          asset.vendor ?? "",
          invoices,
          await names.userName(asset.createdByUserId),
          "",
        ]);
      }
      for (const row of custody) {
        if (row.status === "cancelled") continue;
        const holder = await names.holder(row.assigneeId, row.assigneePersonId);
        if (inMonth(row.assignedAt)) {
          out.push([
            day(row.assignedAt),
            "Asset assigned",
            asset.assetTag,
            asset.name,
            ...cost,
            (await names.location(row.locationId)) || (await placeAt(row.assignedAt)),
            "",
            holder.name,
            holder.email,
            await names.userName(row.assignedByUserId),
            row.notes ?? "",
          ]);
        }
        if (inMonth(row.returnedAt)) {
          received.push([
            day(row.returnedAt!),
            "Asset returned",
            asset.assetTag,
            asset.name,
            ...cost,
            await placeAt(row.returnedAt! + 1),
            holder.name,
            invoices,
            "",
            row.returnCondition ? `condition: ${row.returnCondition}` : "",
          ]);
        }
      }
      for (const transfer of transfers) {
        if (!inMonth(transfer.createdAt)) continue;
        out.push([
          day(transfer.createdAt),
          "Asset moved",
          asset.assetTag,
          asset.name,
          ...cost,
          await names.location(transfer.fromLocationId),
          await names.location(transfer.toLocationId),
          "",
          "",
          await names.userName(transfer.actorUserId),
          transfer.note ?? "",
        ]);
      }
      if (archivedAt !== undefined && inMonth(archivedAt)) {
        out.push([
          day(archivedAt),
          "Asset archived",
          asset.assetTag,
          asset.name,
          ...cost,
          await placeAt(archivedAt),
          "",
          "",
          "",
          "",
          asset.status === "in_stock" || asset.status === "assigned" ? "" : `status: ${asset.status}`,
        ]);
      }

      // Held at month end: created before it and not archived by then.
      if (archivedAt !== undefined && archivedAt < end) continue;
      const unchangedSince = asset.updatedAt < end;
      const open = custodyAt(custody, end);
      const holder = open
        ? await names.holder(open.assigneeId, open.assigneePersonId)
        : custody.length === 0 && unchangedSince
          ? await names.holder(asset.assigneeId, asset.assigneePersonId)
          : { name: "", email: "" };
      const place = locationAt(asset, transfers, end);
      const location = await names.location(place.id);
      const notes: string[] = [];
      // No move history and edited since: today's location may not be where it was then.
      if (place.current && !unchangedSince && location) notes.push("location as recorded now");
      if (unchangedSince && (asset.status === "retired" || asset.status === "lost" || asset.status === "in_repair")) {
        notes.push(`status: ${asset.status}`);
      }
      held.push([
        asset.assetTag,
        asset.name,
        await names.category(asset.categoryId),
        calendarDay(asset.purchaseDate),
        money(asset.purchaseCostMinor),
        currency,
        holder.name,
        holder.email,
        location,
        invoices,
        notes.join("; "),
      ]);
    }
    return { rows: { received, out, assets: held }, isDone: result.isDone, continueCursor: result.continueCursor };
  },
});

/* ------------------------------------ stock ---------------------------------- */

/** How one stored movement changed the balances at its two ends (see stock.ts planMovement). */
function movementDeltas(move: Doc<"stockMovements">) {
  if (move.movementType === "issue") return { from: move.quantity, to: 0 };
  if (move.movementType === "transfer") return { from: -move.quantity, to: move.quantity };
  return { from: 0, to: move.quantity };
}

export const stockPage = internalQuery({
  args: { jobId: v.id("exportJobs"), paginationOpts: paginationOptsValidator },
  handler: async (ctx, args): Promise<Page> => {
    const loaded = await loadJob(ctx, args.jobId);
    if (!loaded) return empty;
    const { job, end } = loaded;
    const result = await ctx.db
      .query("stockItems")
      .withIndex("by_company_and_sku", (q) => q.eq("tenantId", job.tenantId))
      .paginate(args.paginationOpts);
    const names = new Names(ctx, job.tenantId);
    const rows: string[][] = [];
    for (const item of result.page) {
      if (item.createdAt >= end) continue;
      const quantities = new Map<Id<"locations">, number>();
      const balances = await ctx.db
        .query("stockBalances")
        .withIndex("by_item", (q) => q.eq("stockItemId", item._id))
        .take(500);
      for (const balance of balances) {
        if (balance.tenantId === job.tenantId) quantities.set(balance.locationId, balance.quantity);
      }
      // Undo every movement after the month ended, newest first.
      let undone = 0;
      let approximate = false;
      for await (const move of ctx.db
        .query("stockMovements")
        .withIndex("by_company_and_item", (q) => q.eq("tenantId", job.tenantId).eq("stockItemId", item._id))
        .order("desc")) {
        // Rows come newest-inserted first; createdAt is the movement's own time and decides.
        if (move.createdAt < end) {
          if (move._creationTime < end) break;
          continue;
        }
        if (undone >= STOCK_UNDO_LIMIT) {
          approximate = true;
          break;
        }
        undone += 1;
        const delta = movementDeltas(move);
        if (move.fromLocationId && delta.from !== 0) {
          quantities.set(move.fromLocationId, (quantities.get(move.fromLocationId) ?? 0) - delta.from);
        }
        if (move.toLocationId && delta.to !== 0) {
          quantities.set(move.toLocationId, (quantities.get(move.toLocationId) ?? 0) - delta.to);
        }
      }
      const lines: Array<{ location: string; quantity: number }> = [];
      for (const [locationId, quantity] of quantities) {
        if (quantity !== 0) lines.push({ location: await names.location(locationId), quantity });
      }
      lines.sort((a, b) => a.location.localeCompare(b.location));
      const invoices = lines.length > 0 ? await names.stockInvoices(item._id) : "";
      for (const line of lines) {
        rows.push([
          item.sku,
          approximate ? `${item.name} (approximate)` : item.name,
          line.location,
          String(line.quantity),
          money(item.unitCostMinor),
          times(item.unitCostMinor, line.quantity),
          item.unitCostMinor === undefined ? "" : (item.unitCurrency ?? ""),
          invoices,
        ]);
      }
    }
    return { rows: { stock: rows }, isDone: result.isDone, continueCursor: result.continueCursor };
  },
});

/* ------------------------------------ build ---------------------------------- */

type Reader = (cursor: string | null) => Promise<Page>;

/** Reads every section, then writes the file in the job's format. */
export async function buildMonthEnd(ctx: ActionCtx, job: Doc<"exportJobs">, companyName: string) {
  const jobId = job._id;
  const readers: Reader[] = [
    (cursor) => ctx.runQuery(internal.monthEndReport.invoicesPage, { jobId, paginationOpts: { numItems: INVOICE_PAGE, cursor } }),
    ...STOCK_MOVEMENT_TYPES.map(
      (movementType): Reader =>
        (cursor) =>
          ctx.runQuery(internal.monthEndReport.movementsPage, {
            jobId,
            movementType,
            paginationOpts: { numItems: MOVEMENT_PAGE, cursor },
          }),
    ),
    (cursor) => ctx.runQuery(internal.monthEndReport.assetsPage, { jobId, paginationOpts: { numItems: ASSET_PAGE, cursor } }),
    (cursor) => ctx.runQuery(internal.monthEndReport.stockPage, { jobId, paginationOpts: { numItems: STOCK_PAGE, cursor } }),
  ];
  const rows: MonthEndRows = emptyMonthEndRows();
  let truncated = false;
  read: for (const reader of readers) {
    let cursor: string | null = null;
    for (;;) {
      const page: Page = await reader(cursor);
      for (const key of MONTH_END_SECTION_KEYS) {
        rows[key].push(...(page.rows[key] ?? []));
      }
      if (monthEndRowCount(rows) > EXPORT_MAX_ROWS) {
        truncated = true;
        break read;
      }
      if (page.isDone) break;
      cursor = page.continueCursor;
    }
  }
  // Events read oldest first per source; merge sources by date.
  const byDate = (left: string[], right: string[]) => (left[0] ?? "").localeCompare(right[0] ?? "");
  rows.received.sort(byDate);
  rows.out.sort(byDate);
  rows.invoices.sort((left, right) => (left[1] ?? "").localeCompare(right[1] ?? ""));

  const report = {
    companyName,
    period: job.period!,
    timeZone: effectiveTimeZone(job.timeZone),
    generatedAt: Date.now(),
    sections: rows,
    truncated,
  };
  const blob =
    job.format === "pdf"
      ? new Blob([monthEndPdf(report)], { type: "application/pdf" })
      : job.format === "xlsx"
        ? new Blob([monthEndXlsx(report) as Uint8Array<ArrayBuffer>], { type: XLSX_CONTENT_TYPE })
        : new Blob([monthEndCsv(report)], { type: "text/csv;charset=utf-8" });
  return { blob, rowCount: monthEndRowCount(rows), truncated };
}
