/**
 * Local preview demo invoices. Builds simple PDF invoices that match the
 * seeded catalog (same vendor, purchase date, and price as the assets they
 * cover; stock purchase orders for consumables) and links each one.
 *
 * Same guard as devSeed: only with the local dev bypass on. Safe to rerun;
 * invoice numbers that already exist are skipped.
 *
 *   pnpm exec convex run devSeedInvoices:run
 */
import { LOCAL_PREVIEW_SLUG } from "@itam/shared";
import { v } from "convex/values";
import { deleteStoredFile } from "./lib/files";
import { internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { internalAction, internalMutation, internalQuery } from "./_generated/server";
import { localDevBypassEnabled } from "./lib/localDevBypass";

const DAY = 24 * 60 * 60 * 1000;

const VENDORS: Record<string, { legal: string; address: string[]; prefix: string; terms: string }> = {
  CDW: { legal: "CDW Direct, LLC", address: ["200 N Milwaukee Ave", "Vernon Hills, IL 60061"], prefix: "CDW-", terms: "Net 30" },
  SHI: { legal: "SHI International Corp.", address: ["290 Davidson Ave", "Somerset, NJ 08873"], prefix: "SHI-", terms: "Net 30" },
  "Apple Business": { legal: "Apple Inc. Business Team", address: ["One Apple Park Way", "Cupertino, CA 95014"], prefix: "MA", terms: "Paid by card" },
  "Amazon Business": { legal: "Amazon.com Services LLC", address: ["410 Terry Ave N", "Seattle, WA 98109"], prefix: "AMZ-", terms: "Paid by card" },
  Verizon: { legal: "Verizon Wireless", address: ["One Verizon Way", "Basking Ridge, NJ 07920"], prefix: "VZW-", terms: "Due on receipt" },
  "T-Mobile": { legal: "T-Mobile USA, Inc.", address: ["12920 SE 38th St", "Bellevue, WA 98006"], prefix: "TMO-", terms: "Due on receipt" },
  "Ubiquiti Store": { legal: "Ubiquiti Inc.", address: ["685 Third Ave, 27th Fl", "New York, NY 10017"], prefix: "UI-", terms: "Paid by card" },
};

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

type AssetRow = {
  id: Id<"assets">;
  tag: string;
  name: string;
  make: string;
  model: string;
  vendor: string;
  purchaseDate: number;
  costMinor: number;
  serial: string | null;
};
type StockRow = { id: Id<"stockItems">; sku: string; name: string; unit: string };

export const catalog = internalQuery({
  args: {},
  handler: async (ctx) => {
    const company = await ctx.db
      .query("tenants")
      .withIndex("by_slug", (q) => q.eq("slug", LOCAL_PREVIEW_SLUG))
      .unique();
    if (!company) throw new Error("No local preview company.");
    const assets = await ctx.db
      .query("assets")
      .withIndex("by_company_and_archived", (q) => q.eq("tenantId", company._id).eq("isArchived", false))
      .take(600);
    const assetRows: AssetRow[] = [];
    for (const asset of assets) {
      if (!asset.vendor || !asset.purchaseDate || !asset.purchaseCostMinor) continue;
      const serial = await ctx.db
        .query("assetSerials")
        .withIndex("by_asset", (q) => q.eq("assetId", asset._id))
        .first();
      assetRows.push({
        id: asset._id,
        tag: asset.assetTag,
        name: asset.name,
        make: asset.make ?? "",
        model: asset.model ?? "",
        vendor: asset.vendor,
        purchaseDate: asset.purchaseDate,
        costMinor: asset.purchaseCostMinor,
        serial: serial?.serialRaw ?? null,
      });
    }
    const stock = await ctx.db
      .query("stockItems")
      .withIndex("by_company_and_archived", (q) => q.eq("tenantId", company._id).eq("isArchived", false))
      .take(200);
    const existing = await ctx.db
      .query("invoices")
      .withIndex("by_company", (q) => q.eq("tenantId", company._id))
      .take(1000);
    return {
      assets: assetRows,
      stock: stock.map((item): StockRow => ({ id: item._id, sku: item.sku, name: item.name, unit: item.unit })),
      existingNumbers: existing.map((row) => row.invoiceNumber).filter((n): n is string => Boolean(n)),
    };
  },
});

export const insert = internalMutation({
  args: {
    invoiceNumber: v.string(),
    fileName: v.string(),
    storageId: v.id("_storage"),
    sha256: v.string(),
    createdAt: v.number(),
    assetIds: v.array(v.id("assets")),
    stockItemIds: v.array(v.id("stockItems")),
  },
  handler: async (ctx, args) => {
    if (!localDevBypassEnabled()) throw new Error("devSeedInvoices only runs with the local dev bypass.");
    const company = await ctx.db
      .query("tenants")
      .withIndex("by_slug", (q) => q.eq("slug", LOCAL_PREVIEW_SLUG))
      .unique();
    if (!company) throw new Error("No local preview company.");
    const tenantId = company._id;
    const taken = await ctx.db
      .query("invoices")
      .withIndex("by_company_and_number", (q) => q.eq("tenantId", tenantId).eq("invoiceNumber", args.invoiceNumber))
      .first();
    if (taken) {
      await ctx.storage.delete(args.storageId);
      return { skipped: true };
    }
    const users = await ctx.db
      .query("users")
      .withIndex("by_tenant", (q) => q.eq("tenantId", tenantId))
      .take(200);
    const uploader =
      users.find((user) => user.department === "IT" && user.lifecycle === "active") ?? users[0];
    const invoiceId = await ctx.db.insert("invoices", {
      tenantId,
      invoiceNumber: args.invoiceNumber,
      fileName: args.fileName,
      contentType: "application/pdf",
      storageId: args.storageId,
      contentSha256: args.sha256,
      searchText: [args.invoiceNumber, args.fileName].join(" ").toLowerCase(),
      createdAt: args.createdAt,
      ...(uploader ? { uploadedByUserId: uploader._id } : {}),
    });
    for (const assetId of args.assetIds) {
      await ctx.db.insert("invoiceAssetLinks", {
        tenantId,
        invoiceId,
        assetId,
        createdAt: args.createdAt,
        ...(uploader ? { linkedByUserId: uploader._id } : {}),
      });
    }
    for (const stockItemId of args.stockItemIds) {
      await ctx.db.insert("invoiceStockLinks", {
        tenantId,
        invoiceId,
        stockItemId,
        createdAt: args.createdAt,
        ...(uploader ? { linkedByUserId: uploader._id } : {}),
      });
    }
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

type Line = { description: string; detail?: string; qty: number; unitMinor: number };
type PlannedInvoice = {
  vendor: string;
  number: string;
  date: number;
  po: string;
  lines: Line[];
  assetIds: Id<"assets">[];
  stockItemIds: Id<"stockItems">[];
};

export const run = internalAction({
  args: {},
  handler: async (ctx): Promise<{ created: number; skipped: number; assetLinks: number; stockLinks: number }> => {
    if (!localDevBypassEnabled()) throw new Error("devSeedInvoices only runs with the local dev bypass.");
    const data = await ctx.runQuery(internal.devSeedInvoices.catalog, {});
    const existing = new Set(data.existingNumbers);
    let seed = 4242;
    const rand = () => {
      seed = (seed * 1103515245 + 12345) % 2147483648;
      return seed / 2147483648;
    };
    const plans: PlannedInvoice[] = [];
    let counter = 0;
    const numberFor = (vendor: string) => {
      counter += 1;
      const prefix = VENDORS[vendor]?.prefix ?? "INV-";
      return `${prefix}${prefix === "MA" ? 7000000000 + counter * 7919 : 880000 + counter * 37}`;
    };

    // Asset purchases: same vendor, bought within a few weeks, up to 8 per invoice.
    const sorted = [...data.assets].sort((a, b) => a.vendor.localeCompare(b.vendor) || a.purchaseDate - b.purchaseDate);
    const batches: AssetRow[][] = [];
    for (const asset of sorted) {
      const current = batches[batches.length - 1];
      const head = current?.[0];
      if (current && head && head.vendor === asset.vendor && asset.purchaseDate - head.purchaseDate < 40 * DAY && current.length < 8) {
        current.push(asset);
      } else {
        batches.push([asset]);
      }
    }
    // Most purchases have their invoice on file; a few are still missing, like a real shop.
    const chosen = batches.filter((batch) => batch.length >= 2 || rand() < 0.35).filter(() => rand() < 0.8);
    const stockBySku = new Map(data.stock.map((item) => [item.sku, item]));
    const accessoriesFor = (vendor: string): string[] =>
      vendor === "Apple Business" ? ["PWR-96W-USBC", "BAG-SLEEVE-14"] : vendor === "CDW" ? ["ADP-USBC-ETH", "BAG-BACKPACK"] : [];
    for (const batch of chosen) {
      const vendor = batch[0]!.vendor;
      const date = Math.min(...batch.map((asset) => asset.purchaseDate));
      const grouped = new Map<string, AssetRow[]>();
      for (const asset of batch) {
        const key = `${asset.make} ${asset.model}|${asset.costMinor}`;
        grouped.set(key, [...(grouped.get(key) ?? []), asset]);
      }
      const lines: Line[] = [...grouped.values()].map((rows) => ({
        description: `${rows[0]!.make} ${rows[0]!.model}`,
        detail: `Serials: ${rows.map((row) => row.serial ?? row.tag).join(", ")}`,
        qty: rows.length,
        unitMinor: rows[0]!.costMinor,
      }));
      const stockItemIds: Id<"stockItems">[] = [];
      if (batch.length >= 4 && rand() < 0.5) {
        for (const sku of accessoriesFor(vendor)) {
          const item = stockBySku.get(sku);
          if (!item) continue;
          stockItemIds.push(item.id);
          lines.push({ description: item.name, detail: `SKU ${item.sku}`, qty: batch.length, unitMinor: STOCK_PRICES[sku] ?? 2500 });
        }
      }
      plans.push({
        vendor,
        number: numberFor(vendor),
        date,
        po: `PO ${4100 + Math.floor(rand() * 899)}`,
        lines,
        assetIds: batch.map((asset) => asset.id),
        stockItemIds,
      });
    }

    // Stock purchase orders: consumables restocks spread over the last year and a half.
    const stockVendors = ["CDW", "Amazon Business", "Amazon Business", "SHI"];
    for (let i = 0; i < 14; i += 1) {
      const vendor = stockVendors[i % stockVendors.length]!;
      const count = 3 + Math.floor(rand() * 4);
      const picked = new Map<string, StockRow>();
      while (picked.size < Math.min(count, data.stock.length)) {
        const item = data.stock[Math.floor(rand() * data.stock.length)]!;
        if (STOCK_PRICES[item.sku] !== undefined) picked.set(item.sku, item);
        if (picked.size === 0 && data.stock.every((row) => STOCK_PRICES[row.sku] === undefined)) break;
      }
      if (picked.size === 0) continue;
      const items = [...picked.values()];
      plans.push({
        vendor,
        number: numberFor(vendor),
        date: Date.now() - Math.floor((20 + rand() * 520) * DAY),
        po: `PO ${4100 + Math.floor(rand() * 899)}`,
        lines: items.map((item) => ({
          description: item.name,
          detail: `SKU ${item.sku}`,
          qty: (item.sku.startsWith("CBL") ? 10 : 2) + Math.floor(rand() * 20),
          unitMinor: STOCK_PRICES[item.sku]!,
        })),
        assetIds: [],
        stockItemIds: items.map((item) => item.id),
      });
    }

    let created = 0;
    let skipped = 0;
    let assetLinks = 0;
    let stockLinks = 0;
    for (const plan of plans) {
      if (existing.has(plan.number)) {
        skipped += 1;
        continue;
      }
      const bytes = invoicePdf(plan);
      const hashed = await crypto.subtle.digest("SHA-256", bytes);
      const sha256 = [...new Uint8Array(hashed)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
      const storageId = await ctx.storage.store(new Blob([bytes], { type: "application/pdf" }));
      const vendorSlug = plan.vendor.replace(/[^A-Za-z]/g, "");
      const result = await ctx.runMutation(internal.devSeedInvoices.insert, {
        invoiceNumber: plan.number,
        fileName: `${vendorSlug}_Invoice_${plan.number.replace(/^[A-Z]+-?/, "")}.pdf`,
        storageId,
        sha256,
        createdAt: Math.min(Date.now() - DAY, plan.date + Math.floor(2 + rand() * 10) * DAY),
        assetIds: plan.assetIds,
        stockItemIds: plan.stockItemIds,
      });
      if (result.skipped) {
        skipped += 1;
      } else {
        created += 1;
        assetLinks += plan.assetIds.length;
        stockLinks += plan.stockItemIds.length;
      }
    }
    return { created, skipped, assetLinks, stockLinks };
  },
});

function money(minor: number) {
  return `$${(minor / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function pdfText(value: string) {
  return value.replace(/[^\x20-\x7e]/g, "").replace(/\\/g, "\\\\").replace(/\(/g, "\\(").replace(/\)/g, "\\)");
}

/** A one-page (or more) Letter PDF built by hand: Helvetica text and a few rules. */
function invoicePdf(plan: PlannedInvoice): Uint8Array<ArrayBuffer> {
  const vendor = VENDORS[plan.vendor] ?? { legal: plan.vendor, address: [], prefix: "", terms: "Net 30" };
  const subtotal = plan.lines.reduce((sum, line) => sum + line.qty * line.unitMinor, 0);
  const tax = Math.round(subtotal * 0.0625);
  const shipping = subtotal > 50000 ? 0 : 1499;
  const date = new Date(plan.date).toLocaleDateString("en-US", { year: "numeric", month: "long", day: "numeric" });
  const due = new Date(plan.date + 30 * DAY).toLocaleDateString("en-US", { year: "numeric", month: "long", day: "numeric" });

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
    text(50, 646, 10, "Northwind Labs, Inc. - Accounts Payable");
    text(50, 633, 10, "233 S Wacker Dr, Suite 4400");
    text(50, 620, 10, "Chicago, IL 60606");
    text(330, 660, 9, "SHIP TO", true);
    text(330, 646, 10, "Northwind Labs - IT Department");
    text(330, 633, 10, "Attn: IT Stockroom");
    text(330, 620, 10, "233 S Wacker Dr, Chicago, IL 60606");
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
  const totals: Array<[string, string, boolean]> = [
    ["Subtotal", money(subtotal), false],
    ["Shipping", shipping === 0 ? "Free" : money(shipping), false],
    ["Sales tax (6.25%)", money(tax), false],
    ["Total due", money(subtotal + tax + shipping), true],
  ];
  for (const [label, value, bold] of totals) {
    right(470, y, bold ? 11 : 10, label, bold);
    right(556, y, bold ? 11 : 10, value, bold);
    y -= bold ? 18 : 14;
  }
  text(50, 96, 9, vendor.terms.startsWith("Paid") ? `Terms: ${vendor.terms}. Paid in full on ${date}.` : `Terms: ${vendor.terms}. Payment due ${due}.`);
  text(50, 83, 9, "Questions about this invoice? Contact your account team and reference the invoice number.");
  text(50, 60, 8, "Sample document generated for the Nidus local preview. Not a real invoice.");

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

/** Removes invoices this seed created (file names like Vendor_Invoice_123.pdf), their links, and files. */
export const clear = internalMutation({
  args: {},
  handler: async (ctx) => {
    if (!localDevBypassEnabled()) throw new Error("devSeedInvoices only runs with the local dev bypass.");
    const company = await ctx.db
      .query("tenants")
      .withIndex("by_slug", (q) => q.eq("slug", LOCAL_PREVIEW_SLUG))
      .unique();
    if (!company) throw new Error("No local preview company.");
    const invoices = await ctx.db
      .query("invoices")
      .withIndex("by_company", (q) => q.eq("tenantId", company._id))
      .take(1000);
    let removed = 0;
    for (const invoice of invoices) {
      if (!/^[A-Za-z]+_Invoice_\d+\.pdf$/.test(invoice.fileName)) continue;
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
      await deleteStoredFile(ctx, invoice);
      await ctx.db.delete(invoice._id);
      removed += 1;
    }
    // Activity entries for seed invoices that no longer exist.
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
