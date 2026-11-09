/**
 * Per-SKU reorder points (issue #64). An item is low when it still has units
 * but is at or below its reorder point. The item's own value wins; otherwise
 * the company default; otherwise DEFAULT_REORDER_POINT, the fixed threshold
 * from before reorder points were configurable.
 */
export const DEFAULT_REORDER_POINT = 3;
export const MAX_REORDER_POINT = 1_000_000;

export type StockLevel = "ok" | "low" | "out";

export function isValidReorderPoint(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0 && value <= MAX_REORDER_POINT;
}

/** The reorder point that applies to an item. Invalid stored values are ignored. */
export function effectiveReorderPoint(itemReorderPoint?: number | null, companyDefault?: number | null) {
  if (isValidReorderPoint(itemReorderPoint)) return itemReorderPoint;
  if (isValidReorderPoint(companyDefault)) return companyDefault;
  return DEFAULT_REORDER_POINT;
}

/** Zero (or less) is out. At or below the reorder point is low. A reorder point of 0 never shows low. */
export function stockLevel(onHand: number, reorderPoint: number = DEFAULT_REORDER_POINT): StockLevel {
  if (onHand <= 0) return "out";
  if (onHand <= reorderPoint) return "low";
  return "ok";
}
