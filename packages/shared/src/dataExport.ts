/**
 * Export center (issue #63). Company-scoped CSV downloads for the core
 * modules. The column lists here are the single source for the server that
 * writes the file and the page that describes it. Column names follow the CSV
 * import (`asset_tag`, `sku`, `location`, ...) where the two overlap.
 */

import type { Permission } from "./roles";

export const EXPORT_KINDS = ["assets", "stock", "tickets", "locations", "categories"] as const;
export type ExportKind = (typeof EXPORT_KINDS)[number];

export const EXPORT_KIND_LABELS: Record<ExportKind, string> = {
  assets: "Assets",
  stock: "Stock",
  tickets: "Tickets",
  locations: "Locations",
  categories: "Categories",
};

export const EXPORT_KIND_DESCRIPTIONS: Record<ExportKind, string> = {
  assets: "One row per asset with its category, location, serials, purchase details, assignee, and custom fields.",
  stock: "One row per SKU and location with the on-hand quantity and the item's own reorder point. Items with no stock get one row with no location.",
  tickets: "Freshdesk tickets Nidus has seen, newest first, with their classification and linked asset tags.",
  locations: "Every location with its code, kind, full path, and parent.",
  categories: "Asset and stock categories with their custom field keys.",
};

/**
 * Who may export a module: the same permissions that open its list page.
 * Holding any one of them is enough.
 */
export const EXPORT_PERMISSIONS: Record<ExportKind, readonly Permission[]> = {
  assets: ["assets.read"],
  stock: ["inventory.read"],
  tickets: ["support.read"],
  locations: ["assets.read", "inventory.read"],
  categories: ["assets.read", "inventory.read"],
};

export function canExport(kind: ExportKind, permissions: readonly Permission[]) {
  return EXPORT_PERMISSIONS[kind].some((permission) => permissions.includes(permission));
}

export function isExportKind(value: string): value is ExportKind {
  return (EXPORT_KINDS as readonly string[]).includes(value);
}

/** Whether the module has archived rows that the "include archived" filter can add. */
export function exportHasArchived(kind: ExportKind) {
  return kind !== "tickets";
}

export const EXPORT_COLUMNS: Record<ExportKind, readonly string[]> = {
  assets: [
    "asset_tag",
    "name",
    "category",
    "status",
    "condition",
    "location",
    "make",
    "model",
    "serial",
    "additional_serials",
    "purchase_date",
    "purchase_cost",
    "currency",
    "vendor",
    "warranty_expires",
    "notes",
    "assigned_to",
    "assigned_to_email",
    "archived",
    "created_at",
    "updated_at",
  ],
  stock: ["sku", "name", "unit", "description", "category", "reorder_point", "location", "quantity", "archived", "updated_at"],
  tickets: [
    "ticket_id",
    "subject",
    "status",
    "classification",
    "opened_at",
    "requester_email",
    "origin",
    "linked_assets",
    "url",
  ],
  locations: ["name", "code", "kind", "path", "parent", "archived", "created_at", "updated_at"],
  categories: ["name", "slug", "kind", "description", "fields", "archived", "created_at", "updated_at"],
};

/** Rows in one file. Past this the file stops and says so. */
export const EXPORT_MAX_ROWS = 50_000;
/** Records one background page reads. */
export const EXPORT_PAGE_SIZE = 200;
/** A finished file is downloadable for this long, then it is deleted. */
export const EXPORT_RETENTION_MS = 7 * 24 * 60 * 60 * 1000;
/** Exports one person may have queued or running at once. */
export const EXPORT_MAX_ACTIVE = 3;
/** A job still running after this is shown as failed (the background run died). */
export const EXPORT_STALE_MS = 15 * 60 * 1000;

const FORMULA_START = /^[=+\-@\t\r＝＋－＠]/;
const PLAIN_NUMBER = /^-?\d+(\.\d+)?$/;

/**
 * Spreadsheet apps run a cell that starts with = + - @ (or a tab or carriage
 * return) as a formula. Such a cell gets a leading apostrophe so it opens as
 * text. A plain number such as -3 is left alone; it is not a formula.
 */
export function neutralizeFormula(value: string) {
  return FORMULA_START.test(value) && !PLAIN_NUMBER.test(value) ? `'${value}` : value;
}

/** One CSV field: formula-protected, then quoted when it needs it. */
export function csvCell(value: string) {
  const safe = neutralizeFormula(value);
  return /[",\r\n]/.test(safe) || safe !== safe.trim() ? `"${safe.replace(/"/g, '""')}"` : safe;
}

/**
 * RFC 4180 CSV with CRLF line ends and a UTF-8 byte order mark, so Excel
 * reads accents and symbols correctly. The CSV import drops the mark.
 */
export function toCsv(headers: readonly string[], rows: readonly (readonly string[])[]) {
  const lines = [headers, ...rows].map((row) => row.map(csvCell).join(","));
  return `﻿${lines.join("\r\n")}\r\n`;
}

/** `2026-11-08T14:32:05Z`: UTC, no milliseconds. */
export function exportTimestamp(ms: number) {
  return new Date(ms).toISOString().replace(/\.\d{3}Z$/, "Z");
}

/** `nidus-northwind-assets-2026-11-08-1432-utc.csv` */
export function exportFileName(companySlug: string, kind: ExportKind, ms: number) {
  const iso = new Date(ms).toISOString();
  const stamp = `${iso.slice(0, 10)}-${iso.slice(11, 13)}${iso.slice(14, 16)}`;
  const slug = companySlug.toLowerCase().replace(/[^a-z0-9-]+/g, "-").replace(/^-+|-+$/g, "") || "company";
  return `nidus-${slug}-${kind}-${stamp}-utc.csv`;
}

/** A stored custom field value (`valueJson`) as one cell. */
export function customFieldCell(valueJson: string) {
  let value: unknown;
  try {
    value = JSON.parse(valueJson);
  } catch {
    return valueJson;
  }
  if (value === null || value === undefined) {
    return "";
  }
  if (typeof value === "boolean") {
    return value ? "yes" : "no";
  }
  if (Array.isArray(value)) {
    return value.map((item) => String(item)).join("; ");
  }
  if (typeof value === "object") {
    return JSON.stringify(value);
  }
  return String(value);
}

/** Whole minor units as a 2-decimal amount, the form the import reads (129900 → 1299.00). */
export function minorToAmount(minor: number) {
  const sign = minor < 0 ? "-" : "";
  const abs = Math.abs(Math.round(minor));
  return `${sign}${Math.floor(abs / 100)}.${String(abs % 100).padStart(2, "0")}`;
}
