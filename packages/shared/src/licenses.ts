/**
 * Software licenses and SaaS subscriptions: seat counts, renewals, cost, and
 * who (or which device) holds each seat.
 */
export const LICENSE_KINDS = ["subscription", "perpetual", "saas"] as const;
export type LicenseKind = (typeof LICENSE_KINDS)[number];

export const LICENSE_KIND_LABELS: Record<LicenseKind, string> = {
  subscription: "Subscription",
  perpetual: "Perpetual",
  saas: "SaaS (per user)",
};

export const LICENSE_BILLING = ["monthly", "yearly", "one_time"] as const;
export type LicenseBilling = (typeof LICENSE_BILLING)[number];

export const LICENSE_BILLING_LABELS: Record<LicenseBilling, string> = {
  monthly: "Monthly",
  yearly: "Yearly",
  one_time: "One time",
};

export const LICENSE_NAME_MAX = 120;
export const LICENSE_SEATS_MAX = 1_000_000;
/** Renewals this close are flagged and reminded. */
export const RENEWAL_SOON_DAYS = 30;

/** Whole days from `today` to `day` (both YYYY-MM-DD), negative when past. */
export function daysUntil(day: string, today: string) {
  const at = Date.parse(`${day}T00:00:00Z`);
  const now = Date.parse(`${today}T00:00:00Z`);
  if (!Number.isFinite(at) || !Number.isFinite(now)) return null;
  return Math.round((at - now) / 86_400_000);
}

export type RenewalState = "none" | "ok" | "soon" | "overdue";

export function renewalState(day: string | null | undefined, today: string, soonDays = RENEWAL_SOON_DAYS): RenewalState {
  if (!day) return "none";
  const days = daysUntil(day, today);
  if (days === null) return "none";
  if (days < 0) return "overdue";
  return days <= soonDays ? "soon" : "ok";
}

/** Cost per year in minor units, for comparing monthly and yearly plans. One-time costs count as zero. */
export function annualCostMinor(costMinor: number | null | undefined, billing: LicenseBilling | null | undefined) {
  if (!costMinor || !billing) return 0;
  if (billing === "monthly") return costMinor * 12;
  if (billing === "yearly") return costMinor;
  return 0;
}

/** Seats in use against the total; null total means unlimited. */
export function seatUsage(used: number, total: number | null | undefined) {
  if (total === null || total === undefined) return { used, total: null, free: null, over: false };
  return { used, total, free: Math.max(0, total - used), over: used > total };
}
