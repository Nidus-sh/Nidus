import { daysUntil } from "./licenses";

/**
 * Contracts (module `contracts`): support, maintenance, leases, extended
 * warranties and other service agreements, with the assets they cover.
 * `noticeDays` is how long before the end the contract must be cancelled or
 * renegotiated; the alert fires on that decision day, not the end day.
 */
export const CONTRACT_KINDS = ["support", "maintenance", "lease", "warranty", "service", "other"] as const;
export type ContractKind = (typeof CONTRACT_KINDS)[number];

export const CONTRACT_KIND_LABELS: Record<ContractKind, string> = {
  support: "Support",
  maintenance: "Maintenance",
  lease: "Lease",
  warranty: "Extended warranty",
  service: "Service agreement",
  other: "Other",
};

export const CONTRACT_NOTICE_MAX_DAYS = 365;
export const RENEWAL_ALERT_DAYS = 30;

/** The day a decision is needed: the end day minus the notice period. */
export function contractDecisionDay(endDay: string, noticeDays: number | null | undefined) {
  const days = noticeDays && noticeDays > 0 ? noticeDays : 0;
  const at = Date.parse(`${endDay}T00:00:00Z`) - days * 86_400_000;
  return Number.isFinite(at) ? new Date(at).toISOString().slice(0, 10) : endDay;
}

export type ContractState = "no_end" | "active" | "decide_soon" | "decision_passed" | "ended";

export function contractState(
  contract: { endDay?: string | null; noticeDays?: number | null },
  today: string,
  soonDays = RENEWAL_ALERT_DAYS,
): ContractState {
  if (!contract.endDay) return "no_end";
  const toEnd = daysUntil(contract.endDay, today);
  if (toEnd === null) return "no_end";
  if (toEnd < 0) return "ended";
  const toDecision = daysUntil(contractDecisionDay(contract.endDay, contract.noticeDays), today) ?? toEnd;
  if (toDecision < 0) return "decision_passed";
  return toDecision <= soonDays ? "decide_soon" : "active";
}

/** ISO week key (e.g. 2026-W46), for at-most-weekly digests. */
export function isoWeekKey(now: number) {
  const date = new Date(now);
  const day = (date.getUTCDay() + 6) % 7;
  date.setUTCDate(date.getUTCDate() - day + 3);
  const firstThursday = new Date(Date.UTC(date.getUTCFullYear(), 0, 4));
  const week = 1 + Math.round(((date.getTime() - firstThursday.getTime()) / 86_400_000 - 3 + ((firstThursday.getUTCDay() + 6) % 7)) / 7);
  return `${date.getUTCFullYear()}-W${String(week).padStart(2, "0")}`;
}
