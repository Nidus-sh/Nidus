import { describe, expect, test } from "vitest";
import { buildSignedReceiptPdf, pdfSafe, toBase64 } from "./receiptPdf";

describe("signed receipt PDF", () => {
  test("builds a PDF with many lines, non-Latin text and a drawn signature", async () => {
    const lines = Array.from({ length: 50 }, (_, index) => ({
      kind: "asset" as const,
      assetId: `a${index}`,
      custodyAssignmentId: `c${index}`,
      assetTag: `LT-${index}`,
      name: `Laptop “${index}” – 東京`,
      serial: `SN-${index}`,
      quantity: 1 as const,
      unitCostMinor: 129900,
      currency: "USD",
      invoices: [{ invoiceId: "i1", invoiceNumber: "INV-1", vendor: "Contoso", invoiceDate: 0 }],
    }));
    const bytes = await buildSignedReceiptPdf({
      companyName: "Acme",
      reference: "3F9A-21C0",
      recipientName: "Zoë Ångström",
      recipientEmail: "zoe@acme.example",
      lines,
      note: "New starter kit",
      requestedByName: "Ada",
      requestedAt: Date.UTC(2026, 10, 15, 9),
      signedAt: Date.UTC(2026, 10, 15, 10),
      signerName: "Zoë Ångström",
      strokes: [{ points: [{ x: 0.1, y: 0.2 }, { x: 0.9, y: 0.8 }] }],
      howSigned: "In person, on a device handed to them and witnessed by Ada",
      statement: "I confirm that I personally received the items.",
      contentHash: "a".repeat(64),
      signatureHash: "b".repeat(64),
      timeZone: "America/Chicago",
    });
    expect(new TextDecoder().decode(bytes.slice(0, 5))).toBe("%PDF-");
    expect(bytes.length).toBeGreaterThan(2000);
    expect(toBase64(bytes).length).toBeGreaterThan(bytes.length);
  });

  test("text outside Latin-1 is replaced, not thrown on", () => {
    expect(pdfSafe("“Hi” – 東京 Zoë")).toBe('"Hi" - ?? Zoë');
  });
});
