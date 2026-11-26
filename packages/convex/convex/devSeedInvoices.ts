/**
 * Demo invoices for a dev company, built from its own data so they match:
 * - every asset with a vendor, cost and purchase date is on one invoice from
 *   that vendor, dated on its purchase day, at its recorded cost, with its
 *   serial (assets bought from one vendor within a week share an invoice);
 * - every stock receipt day becomes one purchase order for the quantities
 *   received that day, at the item's unit cost;
 * - stock items with no unit cost get a realistic one first, so the invoice,
 *   the stock page and the month-end report agree.
 *
 * Invoices carry their number, date, vendor and total, and their PDF is
 * stored in R2 (lib/files.ts) like a real upload. Numbers come from what an
 * invoice covers, so a rerun skips invoices that already exist. Each run
 * uploads a batch and schedules the next until everything is covered.
 *
 * Only with the local dev bypass on (dev deployment or local backend).
 *
 *   pnpm exec convex run devSeedInvoices:run '{"slug":"acme"}'
 *   pnpm exec convex run devSeedInvoices:clear '{"slug":"acme"}'
 */
import { DEMO_COMPANY_SLUG, LOCAL_PREVIEW_SLUG, readFileReceipt, tenantFilePrefix } from "@itam/shared";
import { v } from "convex/values";
import { internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import { internalAction, internalMutation, internalQuery, type MutationCtx, type QueryCtx } from "./_generated/server";
import { deleteStoredFile, fileUploadUrl, requireFilesConfig } from "./lib/files";
import { localDevBypassEnabled } from "./lib/localDevBypass";

const DAY = 24 * 60 * 60 * 1000;
/** Invoices uploaded per action run; the next run is scheduled. */
const BATCH = 25;
/** Assets from one vendor bought within this window share an invoice. */
const ASSET_WINDOW = 7 * DAY;
const ASSETS_PER_INVOICE = 8;
const SEED_FILE = /^[A-Za-z]+_Invoice_[A-Z0-9-]+\.pdf$/;

const VENDORS: Record<string, { legal: string; address: string[]; prefix: string; terms: string }> = {
  CDW: { legal: "CDW Direct, LLC", address: ["200 N Milwaukee Ave", "Vernon Hills, IL 60061"], prefix: "CDW-", terms: "Net 30" },
  SHI: { legal: "SHI International Corp.", address: ["290 Davidson Ave", "Somerset, NJ 08873"], prefix: "SHI-", terms: "Net 30" },
  "Apple Business": { legal: "Apple Inc. Business Team", address: ["One Apple Park Way", "Cupertino, CA 95014"], prefix: "MA", terms: "Paid by card" },
  "Amazon Business": { legal: "Amazon.com Services LLC", address: ["410 Terry Ave N", "Seattle, WA 98109"], prefix: "AMZ-", terms: "Paid by card" },
  Verizon: { legal: "Verizon Wireless", address: ["One Verizon Way", "Basking Ridge, NJ 07920"], prefix: "VZW-", terms: "Due on receipt" },
  "T-Mobile": { legal: "T-Mobile USA, Inc.", address: ["12920 SE 38th St", "Bellevue, WA 98006"], prefix: "TMO-", terms: "Due on receipt" },
  "Ubiquiti Store": { legal: "Ubiquiti Inc.", address: ["685 Third Ave, 27th Fl", "New York, NY 10017"], prefix: "UI-", terms: "Paid by card" },
};

/** Where stock items are bought, by SKU family. */
const STOCK_VENDOR_BY_PREFIX: Array<[string, string]> = [
  ["LT-APPL-", "Apple Business"],
  ["DT-APPL-", "Apple Business"],
  ["TAB-APPL-", "Apple Business"],
  ["LT-LEN-", "SHI"],
  ["LT-", "CDW"],
  ["DT-", "CDW"],
  ["MON-LG-", "Amazon Business"],
  ["MON-", "CDW"],
  ["PH-SAMS-", "T-Mobile"],
  ["PH-", "Verizon"],
  ["TAB-", "Amazon Business"],
  ["DCK-CAL-", "Amazon Business"],
  ["DCK-", "CDW"],
  ["CBL-", "Amazon Business"],
  ["ADP-", "Amazon Business"],
  ["PWR-", "CDW"],
  ["PER-", "CDW"],
  ["SUP-", "Amazon Business"],
  ["MEM-", "CDW"],
  ["SEC-", "SHI"],
  ["BAG-", "CDW"],
  ["CASE-", "Amazon Business"],
];

const STOCK_PRICES: Record<string, number> = {
  "CBL-USBC-1M": 1299, "CBL-USBC-2M": 1699, "CBL-HDMI-2M": 1499, "CBL-DP-2M": 1399, "CBL-CAT6-3FT": 299,
  "CBL-CAT6-7FT": 399, "CBL-CAT6-14FT": 599, "CBL-LTG-1M": 1899, "ADP-USBC-HDMI": 2499, "ADP-USBC-ETH": 2999,
  "ADP-USBC-A": 899, "ADP-USBC-MULTI": 5999, "PWR-65W-USBC": 4499, "PWR-96W-USBC": 7900, "PWR-DELL-90W": 3999,
  "PWR-STRIP-6": 2299, "PER-KB-LOGI-MX": 10999, "PER-MS-LOGI-M720": 4999, "PER-MS-LOGI-MX3": 9999,
  "PER-KB-APPLE": 9900, "PER-HS-JABRA-EV2": 26900, "PER-HS-POLY-V4220": 21900, "PER-CAM-LOGI-C920": 6999,
  "PER-STAND-LAPTOP": 3999, "PER-ARM-MON-DUAL": 11999, "SUP-TONER-HP-58A": 13999, "SUP-LABEL-DK2205": 1999,
  "SUP-ASSET-TAGS": 8999, "SUP-WIPES": 1299, "SUP-BATT-AA": 1899, "MEM-SSD-1TB": 8999, "MEM-RAM-16GB": 5499,
  "SEC-YUBIKEY-5C": 5500, "SEC-PRIVACY-14": 4999, "SEC-LOCK-KENS": 3499, "BAG-BACKPACK": 6999,
  "BAG-SLEEVE-14": 2499, "CASE-IPHONE-15": 3999,
};

/** FNV-1a, for stable numbers and fallback prices. */
function hash(value: string) {
  let h = 0x811c9dc5;
  for (let i = 0; i < value.length; i += 1) {
    h ^= value.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h;
}

function stockVendor(sku: string) {
  return STOCK_VENDOR_BY_PREFIX.find(([prefix]) => sku.startsWith(prefix))?.[1] ?? "Amazon Business";
}

/** A known price, else a stable $9.99-$59.99 from the SKU. */
function stockPrice(sku: string) {
  return STOCK_PRICES[sku] ?? 999 + (hash(sku) % 51) * 100;
}

/** UTC midnight of the day holding `ms`: how invoice dates are stored. */
function calendarDay(ms: number) {
  const date = new Date(ms);
  return Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate());
}

async function companyBySlug(ctx: QueryCtx | MutationCtx, slug: string) {
  const company = await ctx.db
    .query("tenants")
    .withIndex("by_slug", (q) => q.eq("slug", slug))
    .unique();
  if (!company) throw new Error(`No company with slug ${slug}.`);
  return company;
}

/** Dev deployments, plus the public demo company on any deployment (demo.ts). */
function assertDev(slug?: string) {
  if (slug === DEMO_COMPANY_SLUG) return;
  if (!localDevBypassEnabled()) throw new Error("devSeedInvoices only runs on a dev deployment (local dev bypass) or for the demo company.");
}

async function assertDevCompany(ctx: QueryCtx | MutationCtx, companyId: Id<"tenants">) {
  assertDev((await ctx.db.get(companyId))?.slug);
}

/* ----------------------------------- plan ------------------------------------ */

type Line = { description: string; detail?: string; qty: number; unitMinor: number };
type Plan = {
  vendor: string;
  number: string;
  date: number;
  uploadedAt: number;
  po: string;
  lines: Line[];
  assetIds: Id<"assets">[];
  stockItemIds: Id<"stockItems">[];
  /** Stock receipts this invoice paid for; each records it (`stockMovements.invoiceId`). */
  receiptIds: Id<"stockMovements">[];
};

/** Unit costs for stock items that have none, so receipts have a price. */
export const priceStock = internalMutation({
  args: { slug: v.string() },
  handler: async (ctx, args) => {
    assertDev(args.slug);
    const company = await companyBySlug(ctx, args.slug);
    const items = await ctx.db
      .query("stockItems")
      .withIndex("by_company_and_sku", (q) => q.eq("tenantId", company._id))
      .take(1000);
    let priced = 0;
    for (const item of items) {
      if (item.unitCostMinor !== undefined) continue;
      await ctx.db.patch(item._id, { unitCostMinor: stockPrice(item.sku), unitCurrency: "USD", updatedAt: Date.now() });
      priced += 1;
    }
    return { priced };
  },
});

/** Every invoice the company's data calls for, in date order. */
export const plan = internalQuery({
  args: { slug: v.string() },
  handler: async (ctx, args): Promise<{ companyId: Id<"tenants">; companyName: string; plans: Plan[] }> => {
    assertDev(args.slug);
    const company = await companyBySlug(ctx, args.slug);
    const tenantId = company._id;
    const plans: Plan[] = [];
    const po = (key: string) => `PO ${4100 + (hash(`po:${key}`) % 5899)}`;
    const numberFor = (vendor: string, key: string) => {
      const prefix = VENDORS[vendor]?.prefix ?? "INV-";
      const digits = hash(key) % 1_000_000;
      return prefix === "MA" ? `MA${7_000_000_000 + digits * 997}` : `${prefix}${String(digits).padStart(6, "0")}`;
    };

    // Assets: one vendor, bought within a week, up to 8 per invoice. Assets already on an invoice are left alone.
    const assets: Doc<"assets">[] = [];
    for await (const asset of ctx.db.query("assets").withIndex("by_company_and_tag", (q) => q.eq("tenantId", tenantId))) {
      if (!asset.vendor || !asset.purchaseDate || !asset.purchaseCostMinor) continue;
      const linked = await ctx.db
        .query("invoiceAssetLinks")
        .withIndex("by_company_and_asset", (q) => q.eq("tenantId", tenantId).eq("assetId", asset._id))
        .first();
      if (!linked) assets.push(asset);
    }
    assets.sort((a, b) => a.vendor!.localeCompare(b.vendor!) || a.purchaseDate! - b.purchaseDate! || a.assetTag.localeCompare(b.assetTag));
    const batches: Doc<"assets">[][] = [];
    for (const asset of assets) {
      const current = batches[batches.length - 1];
      const head = current?.[0];
      if (
        current &&
        head &&
        head.vendor === asset.vendor &&
        asset.purchaseDate! - head.purchaseDate! < ASSET_WINDOW &&
        current.length < ASSETS_PER_INVOICE
      ) {
        current.push(asset);
      } else {
        batches.push([asset]);
      }
    }
    for (const batch of batches) {
      const vendor = batch[0]!.vendor!;
      const grouped = new Map<string, Array<{ asset: Doc<"assets">; serial: string }>>();
      for (const asset of batch) {
        const serial = await ctx.db
          .query("assetSerials")
          .withIndex("by_asset", (q) => q.eq("assetId", asset._id))
          .first();
        const key = `${asset.make ?? ""} ${asset.model ?? asset.name}|${asset.purchaseCostMinor}`;
        grouped.set(key, [...(grouped.get(key) ?? []), { asset, serial: serial?.serialRaw ?? asset.assetTag }]);
      }
      const key = batch.map((asset) => asset._id).sort().join(",");
      const date = calendarDay(Math.min(...batch.map((asset) => asset.purchaseDate!)));
      plans.push({
        vendor,
        number: numberFor(vendor, `assets:${key}`),
        date,
        uploadedAt: date + DAY + (hash(key) % (5 * DAY)),
        po: po(key),
        lines: [...grouped.values()].map((rows) => {
          const first = rows[0]!.asset;
          return {
            description: [first.make, first.model].filter(Boolean).join(" ") || first.name,
            detail: `Serials: ${rows.map((row) => row.serial).join(", ")}`,
            qty: rows.length,
            unitMinor: first.purchaseCostMinor!,
          };
        }),
        assetIds: batch.map((asset) => asset._id),
        stockItemIds: [],
        receiptIds: [],
      });
    }

    // Stock: one invoice per vendor per receipt day, for what was received that day.
    const items = new Map<Id<"stockItems">, Doc<"stockItems">>();
    const days = new Map<string, { vendor: string; day: number; at: number; moves: Doc<"stockMovements">[] }>();
    for await (const move of ctx.db
      .query("stockMovements")
      .withIndex("by_company_type_created", (q) => q.eq("tenantId", tenantId).eq("movementType", "receipt"))) {
      if (move.quantity <= 0) continue;
      let item = items.get(move.stockItemId);
      if (!item) {
        const found = await ctx.db.get(move.stockItemId);
        if (!found || found.tenantId !== tenantId) continue;
        item = found;
        items.set(item._id, item);
      }
      const vendor = stockVendor(item.sku);
      const day = calendarDay(move.createdAt);
      const key = `${vendor}|${day}`;
      const group = days.get(key) ?? { vendor, day, at: move.createdAt, moves: [] };
      group.moves.push(move);
      days.set(key, group);
    }
    for (const group of days.values()) {
      const key = group.moves.map((move) => move._id).sort().join(",");
      const number = numberFor(group.vendor, `stock:${key}`);
      const byItem = new Map<Id<"stockItems">, number>();
      for (const move of group.moves) byItem.set(move.stockItemId, (byItem.get(move.stockItemId) ?? 0) + move.quantity);
      const lines: Line[] = [];
      for (const [itemId, qty] of byItem) {
        const item = items.get(itemId)!;
        lines.push({
          description: item.name,
          detail: `SKU ${item.sku}`,
          qty,
          unitMinor: item.unitCostMinor ?? stockPrice(item.sku),
        });
      }
      plans.push({
        vendor: group.vendor,
        number,
        date: group.day,
        // Uploaded the day the stock came in, a few hours after it was received.
        uploadedAt: group.at + (1 + (hash(key) % 6)) * 60 * 60 * 1000,
        po: po(key),
        lines,
        assetIds: [],
        stockItemIds: [...byItem.keys()],
        receiptIds: group.moves.map((move) => move._id),
      });
    }

    const now = Date.now();
    for (const row of plans) row.uploadedAt = Math.min(row.uploadedAt, now - 60_000);
    plans.sort((a, b) => a.date - b.date || a.number.localeCompare(b.number));
    return { companyId: tenantId, companyName: company.name, plans };
  },
});

/* ----------------------------------- write ----------------------------------- */

export const insert = internalMutation({
  args: {
    companyId: v.id("tenants"),
    invoiceNumber: v.string(),
    fileName: v.string(),
    fileKey: v.string(),
    sha256: v.string(),
    vendor: v.string(),
    invoiceDate: v.number(),
    amountMinor: v.number(),
    createdAt: v.number(),
    assetIds: v.array(v.id("assets")),
    stockItemIds: v.array(v.id("stockItems")),
    receiptIds: v.array(v.id("stockMovements")),
  },
  handler: async (ctx, args) => {
    await assertDevCompany(ctx, args.companyId);
    const tenantId = args.companyId;
    if (!args.fileKey.startsWith(tenantFilePrefix(tenantId))) throw new Error("File belongs to another company.");
    const taken =
      (await ctx.db
        .query("invoices")
        .withIndex("by_company_and_number", (q) => q.eq("tenantId", tenantId).eq("invoiceNumber", args.invoiceNumber))
        .first()) ??
      (await ctx.db
        .query("invoices")
        .withIndex("by_company_and_hash", (q) => q.eq("tenantId", tenantId).eq("contentSha256", args.sha256))
        .first());
    if (taken) {
      await deleteStoredFile(ctx, { fileKey: args.fileKey });
      return { skipped: true };
    }
    const users = await ctx.db
      .query("users")
      .withIndex("by_tenant", (q) => q.eq("tenantId", tenantId))
      .take(200);
    const uploader = users.find((user) => user.department === "IT" && !user.isArchived) ?? users.find((user) => !user.isArchived);
    const invoiceId = await ctx.db.insert("invoices", {
      tenantId,
      invoiceNumber: args.invoiceNumber,
      fileName: args.fileName,
      contentType: "application/pdf",
      fileKey: args.fileKey,
      contentSha256: args.sha256,
      amountMinor: args.amountMinor,
      currency: "USD",
      invoiceDate: args.invoiceDate,
      vendor: args.vendor,
      searchText: [args.invoiceNumber, args.fileName, args.vendor].join(" ").toLowerCase(),
      createdAt: args.createdAt,
      ...(uploader ? { uploadedByUserId: uploader._id } : {}),
    });
    const linkedBy = uploader ? { linkedByUserId: uploader._id } : {};
    for (const assetId of args.assetIds) {
      await ctx.db.insert("invoiceAssetLinks", { tenantId, invoiceId, assetId, createdAt: args.createdAt, ...linkedBy });
    }
    for (const stockItemId of args.stockItemIds) {
      const exists = await ctx.db
        .query("invoiceStockLinks")
        .withIndex("by_company_invoice_stock", (q) => q.eq("tenantId", tenantId).eq("invoiceId", invoiceId).eq("stockItemId", stockItemId))
        .first();
      if (!exists) await ctx.db.insert("invoiceStockLinks", { tenantId, invoiceId, stockItemId, createdAt: args.createdAt, ...linkedBy });
    }
    await recordReceipts(ctx, tenantId, invoiceId, args.receiptIds);
    await ctx.db.insert("auditEvents", {
      tenantId,
      action: "catalog.invoice_uploaded",
      entityTable: "invoices",
      entityId: invoiceId,
      createdAt: args.createdAt,
      metadataJson: JSON.stringify({ invoiceNumber: args.invoiceNumber, assets: args.assetIds.length, stock: args.stockItemIds.length }),
      ...(uploader ? { actorUserId: uploader._id } : {}),
    });
    return { skipped: false };
  },
});

/** Each receipt records the invoice it was bought on, unless it already records one. */
async function recordReceipts(ctx: MutationCtx, tenantId: Id<"tenants">, invoiceId: Id<"invoices">, receiptIds: Id<"stockMovements">[]) {
  let recorded = 0;
  for (const id of receiptIds) {
    const move = await ctx.db.get(id);
    if (!move || move.tenantId !== tenantId || move.movementType !== "receipt" || move.invoiceId) continue;
    await ctx.db.patch(move._id, { invoiceId });
    recorded += 1;
  }
  return recorded;
}

/** For invoices made before receipts recorded their invoice: point each covered receipt at it. */
export const linkReceipts = internalMutation({
  args: { companyId: v.id("tenants"), invoiceNumber: v.string(), receiptIds: v.array(v.id("stockMovements")) },
  handler: async (ctx, args) => {
    await assertDevCompany(ctx, args.companyId);
    const invoice = await ctx.db
      .query("invoices")
      .withIndex("by_company_and_number", (q) => q.eq("tenantId", args.companyId).eq("invoiceNumber", args.invoiceNumber))
      .first();
    if (!invoice) return { recorded: 0 };
    return { recorded: await recordReceipts(ctx, args.companyId, invoice._id, args.receiptIds) };
  },
});

export const existingNumbers = internalQuery({
  args: { companyId: v.id("tenants") },
  handler: async (ctx, args) => {
    const numbers: string[] = [];
    for await (const invoice of ctx.db.query("invoices").withIndex("by_company", (q) => q.eq("tenantId", args.companyId))) {
      if (invoice.invoiceNumber) numbers.push(invoice.invoiceNumber);
    }
    return numbers;
  },
});

function totals(plan: Plan) {
  const subtotal = plan.lines.reduce((sum, line) => sum + line.qty * line.unitMinor, 0);
  const tax = Math.round(subtotal * 0.0625);
  const shipping = subtotal > 50000 ? 0 : 1499;
  return { subtotal, tax, shipping, total: subtotal + tax + shipping };
}

/** Uploads up to BATCH missing invoices, then schedules itself for the rest. */
export const run = internalAction({
  args: { slug: v.optional(v.string()), created: v.optional(v.number()) },
  handler: async (ctx, args): Promise<{ created: number; remaining: number; done: boolean; receiptsLinked: number }> => {
    const slug = args.slug ?? LOCAL_PREVIEW_SLUG;
    assertDev(slug);
    const config = requireFilesConfig();
    if (!args.created) await ctx.runMutation(internal.devSeedInvoices.priceStock, { slug });
    const { companyId, companyName, plans } = await ctx.runQuery(internal.devSeedInvoices.plan, { slug });
    const existing = new Set(await ctx.runQuery(internal.devSeedInvoices.existingNumbers, { companyId }));
    const todo = plans.filter((plan) => !existing.has(plan.number));
    // Invoices already on file: make sure their receipts record them (first batch only).
    let receiptsLinked = 0;
    if (!args.created) {
      for (const plan of plans) {
        if (plan.receiptIds.length === 0 || !existing.has(plan.number)) continue;
        const linked = await ctx.runMutation(internal.devSeedInvoices.linkReceipts, {
          companyId,
          invoiceNumber: plan.number,
          receiptIds: plan.receiptIds,
        });
        receiptsLinked += linked.recorded;
      }
    }
    let created = args.created ?? 0;
    for (const plan of todo.slice(0, BATCH)) {
      const bytes = invoicePdf(plan, companyName);
      const uploadUrl = await fileUploadUrl(companyId, "invoice");
      const response = await fetch(uploadUrl, {
        method: "POST",
        headers: { "content-type": "application/pdf" },
        body: new Blob([bytes], { type: "application/pdf" }),
      });
      if (!response.ok) throw new Error(`Invoice upload failed (${response.status}): ${await response.text()}`);
      const { storageId: token } = (await response.json()) as { storageId: string };
      const receipt = await readFileReceipt(config.secret, token);
      if (!receipt) throw new Error("The file Worker returned an invalid receipt.");
      const vendorSlug = plan.vendor.replace(/[^A-Za-z]/g, "");
      const result = await ctx.runMutation(internal.devSeedInvoices.insert, {
        companyId,
        invoiceNumber: plan.number,
        fileName: `${vendorSlug}_Invoice_${plan.number}.pdf`,
        fileKey: receipt.key,
        sha256: receipt.sha256,
        vendor: plan.vendor,
        invoiceDate: plan.date,
        amountMinor: totals(plan).total,
        createdAt: plan.uploadedAt,
        assetIds: plan.assetIds,
        stockItemIds: plan.stockItemIds,
        receiptIds: plan.receiptIds,
      });
      if (!result.skipped) created += 1;
    }
    const remaining = Math.max(0, todo.length - BATCH);
    if (remaining > 0) {
      await ctx.scheduler.runAfter(0, internal.devSeedInvoices.run, { slug, created });
    } else {
      console.log(`devSeedInvoices: ${created} invoices created for ${slug}`);
    }
    return { created, remaining, done: remaining === 0, receiptsLinked };
  },
});

/* ------------------------------------ PDF ------------------------------------ */

function money(minor: number) {
  return `$${(minor / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function pdfText(value: string) {
  return value.replace(/[^\x20-\x7e]/g, "").replace(/\\/g, "\\\\").replace(/\(/g, "\\(").replace(/\)/g, "\\)");
}

/** A one-page (or more) Letter PDF built by hand: Helvetica text and a few rules. */
function invoicePdf(plan: Plan, companyName: string): Uint8Array<ArrayBuffer> {
  const vendor = VENDORS[plan.vendor] ?? { legal: plan.vendor, address: [], prefix: "", terms: "Net 30" };
  const { subtotal, tax, shipping, total } = totals(plan);
  const format = (ms: number) => new Date(ms).toLocaleDateString("en-US", { year: "numeric", month: "long", day: "numeric", timeZone: "UTC" });
  const date = format(plan.date);
  const due = format(plan.date + 30 * DAY);

  const pages: string[][] = [[]];
  let y = 0;
  const op = (line: string) => pages[pages.length - 1]!.push(line);
  const text = (x: number, yy: number, size: number, value: string, bold = false) =>
    op(`BT /${bold ? "F2" : "F1"} ${size} Tf ${x} ${yy} Td (${pdfText(value)}) Tj ET`);
  const right = (xRight: number, yy: number, size: number, value: string, bold = false) =>
    text(xRight - value.length * size * (bold ? 0.6 : 0.52), yy, size, value, bold);
  const rule = (yy: number) => op(`0.75 G 0.5 w 50 ${yy} m 562 ${yy} l S 0 G`);

  const header = () => {
    text(50, 742, 20, vendor.legal, true);
    vendor.address.forEach((line, index) => text(50, 722 - index * 13, 10, line));
    right(562, 742, 22, "INVOICE", true);
    right(562, 720, 10, `Invoice # ${plan.number}`);
    right(562, 707, 10, `Date: ${date}`);
    right(562, 694, 10, `Customer PO: ${plan.po}`);
    text(50, 660, 9, "BILL TO", true);
    text(50, 646, 10, `${companyName} - Accounts Payable`);
    text(330, 660, 9, "SHIP TO", true);
    text(330, 646, 10, `${companyName} - IT Department`);
    text(330, 633, 10, "Attn: IT Stockroom");
    op("0.93 g 50 584 512 18 re f 0 g");
    text(56, 589, 9, "DESCRIPTION", true);
    right(420, 589, 9, "QTY", true);
    right(490, 589, 9, "UNIT PRICE", true);
    right(556, 589, 9, "AMOUNT", true);
    y = 566;
  };
  header();
  for (const line of plan.lines) {
    const detailLines = line.detail ? wrap(line.detail, 78) : [];
    const need = 16 + detailLines.length * 11;
    if (y - need < 140) {
      pages.push([]);
      header();
    }
    text(56, y, 10, line.description, true);
    right(420, y, 10, String(line.qty));
    right(490, y, 10, money(line.unitMinor));
    right(556, y, 10, money(line.qty * line.unitMinor));
    y -= 13;
    for (const detail of detailLines) {
      op("0.4 g");
      text(56, y, 8, detail);
      op("0 g");
      y -= 11;
    }
    rule(y + 4);
    y -= 10;
  }
  y -= 10;
  const rows: Array<[string, string, boolean]> = [
    ["Subtotal", money(subtotal), false],
    ["Shipping", shipping === 0 ? "Free" : money(shipping), false],
    ["Sales tax (6.25%)", money(tax), false],
    ["Total due", money(total), true],
  ];
  for (const [label, value, bold] of rows) {
    right(470, y, bold ? 11 : 10, label, bold);
    right(556, y, bold ? 11 : 10, value, bold);
    y -= bold ? 18 : 14;
  }
  text(50, 96, 9, vendor.terms.startsWith("Paid") ? `Terms: ${vendor.terms}. Paid in full on ${date}.` : `Terms: ${vendor.terms}. Payment due ${due}.`);
  text(50, 83, 9, "Questions about this invoice? Contact your account team and reference the invoice number.");
  text(50, 60, 8, "Sample document generated for Nidus demo data. Not a real invoice.");

  const enc = new TextEncoder();
  const objects: string[] = [];
  const pageIds: number[] = [];
  // 1 catalog, 2 pages, 3 F1, 4 F2, then content/page pairs.
  objects[1] = "<< /Type /Catalog /Pages 2 0 R >>";
  objects[3] = "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>";
  objects[4] = "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>";
  let next = 5;
  pages.forEach((ops, index) => {
    const body = [...ops, `BT /F1 8 Tf 520 40 Td (Page ${index + 1} of ${pages.length}) Tj ET`].join("\n");
    const contentId = next++;
    const pageId = next++;
    objects[contentId] = `<< /Length ${enc.encode(body).length} >>\nstream\n${body}\nendstream`;
    objects[pageId] = `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${contentId} 0 R >>`;
    pageIds.push(pageId);
  });
  objects[2] = `<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(" ")}] /Count ${pageIds.length} >>`;
  let out = "%PDF-1.4\n";
  const offsets: number[] = [];
  for (let id = 1; id < next; id += 1) {
    offsets[id] = enc.encode(out).length;
    out += `${id} 0 obj\n${objects[id]}\nendobj\n`;
  }
  const xref = enc.encode(out).length;
  out += `xref\n0 ${next}\n0000000000 65535 f \n`;
  for (let id = 1; id < next; id += 1) {
    out += `${String(offsets[id]).padStart(10, "0")} 00000 n \n`;
  }
  out += `trailer\n<< /Size ${next} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return enc.encode(out);
}

function wrap(value: string, width: number) {
  const out: string[] = [];
  let line = "";
  for (const word of value.split(" ")) {
    if ((line + " " + word).trim().length > width) {
      out.push(line);
      line = word;
    } else {
      line = (line + " " + word).trim();
    }
  }
  if (line) out.push(line);
  return out;
}

/* ------------------------------------ clear ---------------------------------- */

/** Removes invoices this seed created (file names like Vendor_Invoice_CDW-123456.pdf), their links, files, and audit rows. */
export const clear = internalMutation({
  args: { slug: v.optional(v.string()) },
  handler: async (ctx, args) => {
    assertDev(args.slug ?? LOCAL_PREVIEW_SLUG);
    const company = await companyBySlug(ctx, args.slug ?? LOCAL_PREVIEW_SLUG);
    const invoices = await ctx.db
      .query("invoices")
      .withIndex("by_company", (q) => q.eq("tenantId", company._id))
      .take(1000);
    let removed = 0;
    for (const invoice of invoices) {
      if (!SEED_FILE.test(invoice.fileName)) continue;
      const assetLinks = await ctx.db
        .query("invoiceAssetLinks")
        .withIndex("by_company_and_invoice", (q) => q.eq("tenantId", company._id).eq("invoiceId", invoice._id))
        .collect();
      for (const link of assetLinks) await ctx.db.delete(link._id);
      const stockLinks = await ctx.db
        .query("invoiceStockLinks")
        .withIndex("by_company_and_invoice", (q) => q.eq("tenantId", company._id).eq("invoiceId", invoice._id))
        .collect();
      for (const link of stockLinks) await ctx.db.delete(link._id);
      const receipts = await ctx.db
        .query("stockMovements")
        .withIndex("by_company_and_invoice", (q) => q.eq("tenantId", company._id).eq("invoiceId", invoice._id))
        .collect();
      for (const move of receipts) await ctx.db.patch(move._id, { invoiceId: undefined });
      await deleteStoredFile(ctx, invoice);
      await ctx.db.delete(invoice._id);
      removed += 1;
    }
    const uploads = await ctx.db
      .query("auditEvents")
      .withIndex("by_action", (q) => q.eq("action", "catalog.invoice_uploaded"))
      .take(2000);
    let orphanedAudit = 0;
    for (const event of uploads) {
      if (event.tenantId !== company._id) continue;
      const id = ctx.db.normalizeId("invoices", event.entityId);
      if (!id || (await ctx.db.get(id)) === null) {
        await ctx.db.delete(event._id);
        orphanedAudit += 1;
      }
    }
    return { removed, orphanedAudit };
  },
});
