import { api } from "@itam/convex/api";
import type { Id } from "@itam/convex/dataModel";
import type { useConvex } from "convex/react";
import { uploadToSignedUrl } from "./files";

type Convex = ReturnType<typeof useConvex>;

export type PickedFile = { uri: string; name: string; type: string; size?: number };

/** Uploads an invoice file and saves it (deduplicated by content and number). Returns what happened, in words. */
export async function uploadInvoice(
  convex: Convex,
  file: PickedFile,
  options: { invoiceNumber?: string; assetId?: Id<"assets">; stockItemId?: Id<"stockItems"> },
) {
  const { uploadUrl } = await convex.mutation(api.invoices.generateUploadUrl, {});
  const storageId = await uploadToSignedUrl(uploadUrl, file.uri, file.type);
  const saved = await convex.mutation(api.invoices.save, {
    storageId,
    fileName: file.name,
    contentType: file.type,
    invoiceNumber: options.invoiceNumber,
    assetId: options.assetId,
    stockItemId: options.stockItemId,
  });
  if (!saved.ok) throw new Error(saved.message ?? "The invoice could not be saved.");
  const label = saved.invoiceNumber ? `Invoice ${saved.invoiceNumber}` : "That invoice";
  const subject = options.stockItemId ? "stock item" : "asset";
  if (saved.alreadyLinked) return `${label} is already linked to this ${subject}.`;
  if (saved.reused) return saved.linked ? `${label} was already on file, so it was linked instead of stored again.` : `${label} was already on file.`;
  return saved.linked ? `${label} was saved and linked.` : `${label} was saved.`;
}

export const INVOICE_TYPES = ["application/pdf", "image/jpeg", "image/png", "image/webp"];
export const INVOICE_MAX_BYTES = 25 * 1024 * 1024;
