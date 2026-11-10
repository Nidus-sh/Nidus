import { compressImage, renameForType } from "~/lib/image-compress";

export const INVOICE_MAX_BYTES = 25 * 1024 * 1024;
export const INVOICE_ACCEPT = "application/pdf,image/jpeg,image/png,image/webp,.pdf,.png,.jpg,.jpeg,.webp";

const ALLOWED = new Set(["application/pdf", "image/jpeg", "image/png", "image/webp"]);

export function invoiceFileType(file: File): string | null {
  const type = file.type.trim().toLowerCase();
  if (type === "image/jpg") {
    return "image/jpeg";
  }
  if (ALLOWED.has(type)) {
    return type;
  }
  const name = file.name.toLowerCase();
  if (name.endsWith(".pdf")) return "application/pdf";
  if (name.endsWith(".png")) return "image/png";
  if (name.endsWith(".webp")) return "image/webp";
  if (name.endsWith(".jpg") || name.endsWith(".jpeg")) return "image/jpeg";
  return null;
}

export function invoiceFileError(file: File): string | null {
  if (!invoiceFileType(file)) {
    return "Invoices must be a PDF or an image (JPEG, PNG, or WebP).";
  }
  if (file.size <= 0 || file.size > INVOICE_MAX_BYTES) {
    return "That invoice is empty or larger than 25 MB.";
  }
  return null;
}

/**
 * Shrinks image invoices (long edge 2400px, JPEG) so they stay legible but small.
 * PDFs and images the browser cannot shrink are returned unchanged.
 */
export async function prepareInvoiceFile(file: File): Promise<File> {
  const type = invoiceFileType(file);
  if (!type || type === "application/pdf") {
    return file;
  }
  const blob = await compressImage(file, "document");
  if (blob === file) {
    return file;
  }
  return new File([blob], renameForType(file.name, blob.type), { type: blob.type });
}

/** POSTs the file to the upload URL; returns the signed receipt the save mutation takes as `storageId`. */
export async function postInvoiceFile(file: File, uploadUrl: string): Promise<string> {
  const contentType = invoiceFileType(file);
  const problem = invoiceFileError(file);
  if (!contentType || problem) {
    throw new Error(problem ?? "Invoices must be a PDF or an image (JPEG, PNG, or WebP).");
  }
  const response = await fetch(uploadUrl, {
    method: "POST",
    headers: { "Content-Type": contentType },
    body: file,
  });
  if (!response.ok) {
    throw new Error(`Upload failed (${response.status}).`);
  }
  const body = (await response.json()) as { storageId?: string };
  if (!body.storageId) {
    throw new Error("Upload did not return a file id.");
  }
  return body.storageId;
}

export function invoiceSaveMessage(
  result: {
    reused: boolean;
    linked: boolean;
    alreadyLinked: boolean;
    invoiceNumber: string | null;
  },
  subject: "asset" | "stock item" = "asset",
): string {
  const label = result.invoiceNumber ? `Invoice ${result.invoiceNumber}` : "That invoice";
  if (result.alreadyLinked) {
    return `${label} is already linked to this ${subject}.`;
  }
  if (result.reused && result.linked) {
    return `${label} was already on file. Linked it here.`;
  }
  if (result.reused) {
    return `${label} was already on file.`;
  }
  if (result.linked) {
    return `${label} saved and linked to this ${subject}.`;
  }
  return `${label} saved.`;
}
