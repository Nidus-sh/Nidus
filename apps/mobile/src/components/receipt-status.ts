export type ReceiptStatus = "pending" | "signed" | "declined" | "revoked" | "superseded";

const STATUS: Record<ReceiptStatus, { label: string; filter: string; tone: "warning" | "success" | "danger" | "secondary" }> = {
  pending: { label: "Waiting for signature", filter: "Waiting", tone: "warning" },
  signed: { label: "Signed", filter: "Signed", tone: "success" },
  declined: { label: "Declined", filter: "Declined", tone: "danger" },
  revoked: { label: "Revoked", filter: "Revoked", tone: "secondary" },
  superseded: { label: "Replaced", filter: "Replaced", tone: "secondary" },
};

export const RECEIPT_STATUSES = Object.keys(STATUS) as ReceiptStatus[];

export function statusColorFor(status: string) {
  return STATUS[status as ReceiptStatus] ?? { label: status, filter: status, tone: "secondary" as const };
}
