/**
 * Loaners and reservations (module `loaners`). Assets in the loaner pool can
 * be reserved for a time window, checked out at the IT desk (for example on
 * a shared iPad) and checked back in. Reservations for one asset never
 * overlap while reserved or checked out.
 */
export const LOAN_STATUSES = ["reserved", "checked_out", "returned", "cancelled"] as const;
export type LoanStatus = (typeof LOAN_STATUSES)[number];

export const LOAN_STATUS_LABELS: Record<LoanStatus, string> = {
  reserved: "Reserved",
  checked_out: "Checked out",
  returned: "Returned",
  cancelled: "Cancelled",
};

/** Longest single loan. */
export const LOAN_MAX_DAYS = 90;
/** How far ahead someone can book. */
export const LOAN_BOOK_AHEAD_DAYS = 365;

export function windowsOverlap(aStart: number, aEnd: number, bStart: number, bEnd: number) {
  return aStart < bEnd && bStart < aEnd;
}

export function isLoanActive(status: LoanStatus) {
  return status === "reserved" || status === "checked_out";
}

export function loanOverdue(loan: { status: LoanStatus; endAt: number }, now: number) {
  return loan.status === "checked_out" && loan.endAt < now;
}
