/** What Claude read from an invoice file (#70 follow-up). Amounts are minor units. */
export type InvoiceLineKind = "asset" | "stock" | "other";

export type InvoiceExtractionLine = {
  description: string;
  kind: InvoiceLineKind;
  quantity: number;
  unitPriceMinor: number | null;
  lineTotalMinor: number | null;
  manufacturer: string | null;
  model: string | null;
  partNumber: string | null;
  serialNumbers: string[];
  /** One of the company's category names, or null when none fits. */
  categoryName: string | null;
};

export type InvoiceExtraction = {
  vendor: string | null;
  invoiceNumber: string | null;
  /** UTC midnight. */
  invoiceDate: number | null;
  currency: string | null;
  totalMinor: number | null;
  lines: InvoiceExtractionLine[];
};

/** Largest file sent to Claude. Base64 adds a third, and a request may be 32 MB. */
export const INVOICE_READ_MAX_BYTES = 20 * 1024 * 1024;
export const INVOICE_READ_MAX_LINES = 100;

/** Decimal major units (e.g. 1299.5) to whole minor units. Null for anything not a finite, non-negative amount. */
export function majorToMinor(value: number | null | undefined) {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0 || value > 10_000_000_000) return null;
  return Math.round(value * 100);
}

/** `yyyy-mm-dd` to UTC midnight; null when it is not a real date. */
export function isoDateToUtc(value: string | null | undefined) {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const ms = Date.parse(`${value}T00:00:00.000Z`);
  return Number.isNaN(ms) ? null : ms;
}

/** Whole positive quantity; extraction sometimes returns 0 or fractions for service lines. */
export function cleanQuantity(value: number | null | undefined) {
  if (typeof value !== "number" || !Number.isFinite(value)) return 1;
  const rounded = Math.round(value);
  return Math.min(Math.max(rounded, 1), 10_000);
}
