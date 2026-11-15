/**
 * Staff receipts (#74): the named recipient signs for a list of assets and
 * issued stock. Distinct from the one-asset handoff acknowledgment, which is
 * policy text only. This is basic audit evidence, not a certified e-signature.
 */
export const RECEIPT_TEXT_VERSION = "staff-receipt-v1";

export const RECEIPT_TEXT =
  "I confirm that I personally received the items listed on this receipt, in the quantities shown. I am signing for myself, not for anyone else. Nidus records how I opened this receipt (my sign-in or the link emailed to me), the time, and my signature as a record of this receipt.";

/**
 * Shown above the signing form when the recipient signs on IT's device. The
 * receipt's wording version stays `staff-receipt-v1`; this only says how it
 * was signed.
 */
export const RECEIPT_IN_PERSON_TEXT =
  "I confirm that I personally received the items listed on this receipt, in the quantities shown. I am signing for myself, in person, on a device handed to me by IT. Nidus records the IT person who handed it to me as the witness, the time, and my signature, and emails me a signed copy.";

/** Shown next to the signature. Keeps the copy from over-claiming. */
export const RECEIPT_LEGAL_NOTE =
  "This is an internal record of receipt kept by your company. It is not a certified electronic signature service.";

export const RECEIPT_STATUSES = ["pending", "signed", "declined", "revoked", "superseded"] as const;
export type ReceiptStatus = (typeof RECEIPT_STATUSES)[number];

export const RECEIPT_STATUS_LABELS: Record<ReceiptStatus, string> = {
  pending: "Waiting for signature",
  signed: "Signed",
  declined: "Declined",
  revoked: "Revoked",
  superseded: "Replaced",
};

/**
 * How long an emailed signing link works. Resending replaces the link; the
 * old one stops working.
 */
export const RECEIPT_LINK_TTL_MS = 14 * 24 * 60 * 60 * 1000;

/**
 * `session`: signed in to Nidus. `email_link`: opened the link emailed to
 * them, no sign-in. `in_person`: signed on an IT person's phone, tablet or
 * computer while that person was signed in, who is recorded as the witness.
 */
export const RECEIPT_SIGNED_VIA = ["session", "email_link", "in_person"] as const;
export type ReceiptSignedVia = (typeof RECEIPT_SIGNED_VIA)[number];

/** Most lines on one receipt. */
export const RECEIPT_MAX_LINES = 50;

export type ReceiptInvoiceRef = {
  invoiceId: string;
  invoiceNumber: string | null;
  vendor: string | null;
  invoiceDate: number | null;
};

/** One line, frozen when the receipt is requested. */
export type ReceiptLine =
  | {
      kind: "asset";
      assetId: string;
      custodyAssignmentId: string;
      assetTag: string;
      name: string;
      serial: string | null;
      quantity: 1;
      unitCostMinor: number | null;
      currency: string | null;
      invoices: ReceiptInvoiceRef[];
    }
  | {
      kind: "stock";
      stockMovementId: string;
      stockItemId: string;
      sku: string;
      name: string;
      unit: string;
      quantity: number;
      unitCostMinor: number | null;
      currency: string | null;
      issuedAt: number;
      invoices: ReceiptInvoiceRef[];
    };

/**
 * JSON with object keys sorted at every level, so the same content always
 * hashes the same. Arrays keep their order.
 */
export function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== "object") {
    return JSON.stringify(value ?? null);
  }
  if (Array.isArray(value)) {
    return `[${value.map((entry) => canonicalJson(entry === undefined ? null : entry)).join(",")}]`;
  }
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, entry]) => entry !== undefined)
    .sort(([left], [right]) => (left < right ? -1 : left > right ? 1 : 0));
  return `{${entries.map(([key, entry]) => `${JSON.stringify(key)}:${canonicalJson(entry)}`).join(",")}}`;
}

/** "3F9A-21C0", from the start of the content hash. */
export function receiptReference(contentHash: string): string {
  const head = contentHash.slice(0, 8).toUpperCase();
  return `${head.slice(0, 4)}-${head.slice(4, 8)}`;
}
