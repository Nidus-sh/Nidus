import { addUtcMonths } from "./reporting";

/** Straight-line life used when neither the category nor the company sets one (#70). */
export const DEFAULT_DEPRECIATION_MONTHS = 36;
export const MAX_DEPRECIATION_MONTHS = 240;
export const COST_CENTER_MAX = 64;
/** Assets scanned for budget actuals. The summary says when it stops early. */
export const BUDGET_SCAN_CAP = 5000;

export const MONTH_NAMES = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
] as const;

export function isValidDepreciationMonths(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 1 && value <= MAX_DEPRECIATION_MONTHS;
}

export function isValidFiscalStartMonth(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 1 && value <= 12;
}

/** The category's life, else the company's, else 36 months. Invalid stored values are ignored. */
export function effectiveDepreciationMonths(categoryMonths?: number | null, companyMonths?: number | null) {
  if (isValidDepreciationMonths(categoryMonths)) return categoryMonths;
  if (isValidDepreciationMonths(companyMonths)) return companyMonths;
  return DEFAULT_DEPRECIATION_MONTHS;
}

export function effectiveFiscalStartMonth(month?: number | null) {
  return isValidFiscalStartMonth(month) ? month : 1;
}

/**
 * A fiscal year is named by the calendar year it ends in. With a July start,
 * FY2027 runs 2026-07-01 up to (not including) 2027-07-01. With January, it
 * is the calendar year.
 */
export function fiscalYearRange(fiscalYear: number, startMonth: number) {
  const month = effectiveFiscalStartMonth(startMonth);
  const start = Date.UTC(month === 1 ? fiscalYear : fiscalYear - 1, month - 1, 1);
  return { start, end: addUtcMonths(start, 12) };
}

export function fiscalYearOf(ms: number, startMonth: number) {
  const month = effectiveFiscalStartMonth(startMonth);
  const date = new Date(ms);
  const year = date.getUTCFullYear();
  if (month === 1) return year;
  return date.getUTCMonth() + 1 >= month ? year + 1 : year;
}

export function isValidFiscalYear(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 2000 && value <= 2100;
}

/** Trimmed, single-spaced cost center name. Null when blank or too long. */
export function normalizeCostCenter(raw: string | null | undefined) {
  const value = (raw ?? "").trim().replace(/\s+/g, " ");
  if (!value || value.length > COST_CENTER_MAX) return null;
  return value;
}

/** Case-insensitive key so "IT Ops" and "it ops" are one cost center. */
export function costCenterKey(name: string) {
  return name.trim().replace(/\s+/g, " ").toLowerCase();
}
