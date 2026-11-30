import {
  FILE_PURPOSE_MAX_BYTES,
  FILE_RECEIPT_PREFIX,
  FILE_UPLOAD_TTL_MS,
  filePurposeOf,
  newFileKey,
  normalizeFileContentType,
  readFileReceipt,
  signedFileUrl,
  signedUploadUrl,
  tenantFilePrefix,
  type FilePurpose,
} from "@itam/shared";
import { internal } from "../_generated/api";
import type { Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import { itamError } from "./errors";
import { outboundFetchWithin } from "./outbound";

/**
 * Uploaded images and invoices live in Cloudflare R2 behind the itam-web
 * Worker, not in Convex file storage, so they never show in the Convex
 * dashboard. Convex keeps only the R2 key and signs URLs for it.
 *
 * Env (Convex and the Worker share the secret):
 * - ITAM_FILES_ORIGIN: the Worker origin. Unset means https://nidus.sh (prod);
 *   dev sets it to the preview Worker so dev files never reach the prod bucket.
 * - ITAM_FILES_SECRET: random string, also set as the Worker secret of the same name
 *
 * The Worker also encrypts every file before writing it to R2 with
 * ITAM_FILES_ENCRYPTION_KEY, which exists only on the Worker.
 *
 * Rows written before the move may still hold a Convex `storageId`; those keep
 * reading until `files:migrateLegacy` copies them to R2. New uploads must be R2.
 */

type FilesConfig = { origin: string; secret: string };

const DEFAULT_FILES_ORIGIN = "https://nidus.sh";

export function filesConfig(): FilesConfig | null {
  const origin = (process.env.ITAM_FILES_ORIGIN?.trim() || DEFAULT_FILES_ORIGIN).replace(/\/+$/, "");
  const secret = process.env.ITAM_FILES_SECRET?.trim();
  if (!origin || !secret || secret.length < 32) {
    return null;
  }
  return { origin, secret };
}

export function requireFilesConfig(): FilesConfig {
  const config = filesConfig();
  if (!config) {
    throw itamError("MISCONFIGURED", "File uploads are not set up on this deployment.");
  }
  return config;
}

/** A one-time upload URL on the Worker for a new file owned by this company. */
export async function fileUploadUrl(tenantId: Id<"tenants">, purpose: FilePurpose): Promise<string> {
  const { origin, secret } = requireFilesConfig();
  return await signedUploadUrl(origin, secret, {
    key: newFileKey(tenantId, purpose),
    maxBytes: FILE_PURPOSE_MAX_BYTES[purpose],
    expiresAt: Date.now() + FILE_UPLOAD_TTL_MS,
  });
}

/** Read URL for a stored file: R2 key first, legacy Convex storage otherwise. */
export async function storedFileUrl(
  ctx: QueryCtx | MutationCtx,
  ref: { fileKey?: string | null; storageId?: Id<"_storage"> | null },
): Promise<string | null> {
  if (ref.fileKey) {
    const config = filesConfig();
    return config ? await signedFileUrl(config.origin, config.secret, ref.fileKey) : null;
  }
  if (ref.storageId) {
    return await ctx.storage.getUrl(ref.storageId);
  }
  return null;
}

/**
 * Stores a file an action made (an export) in R2 through the Worker, which
 * encrypts it, and returns its key. The key must come back under this
 * company and purpose. Throws when file storage is not set up: generated
 * files never fall back to Convex storage.
 */
export async function storeGeneratedFile(tenantId: Id<"tenants">, purpose: FilePurpose, blob: Blob): Promise<string> {
  const { secret } = requireFilesConfig();
  const response = await outboundFetchWithin(GENERATED_UPLOAD_TIMEOUT_MS)(await fileUploadUrl(tenantId, purpose), {
    method: "POST",
    headers: { "content-type": normalizeFileContentType(blob.type) || "application/octet-stream" },
    body: blob,
  });
  if (!response.ok) {
    throw new Error(`File upload failed (${response.status}).`);
  }
  const { storageId: token } = (await response.json()) as { storageId: string };
  const receipt = await readFileReceipt(secret, token);
  if (!receipt || !receipt.key.startsWith(tenantFilePrefix(tenantId)) || filePurposeOf(receipt.key) !== purpose) {
    throw new Error("File upload returned an invalid receipt.");
  }
  return receipt.key;
}

const GENERATED_UPLOAD_TIMEOUT_MS = 120_000;

/** A read link that downloads under `fileName` (exports). Null when file storage is not set up. */
export async function downloadFileUrl(fileKey: string, fileName: string): Promise<string | null> {
  const config = filesConfig();
  return config ? await signedFileUrl(config.origin, config.secret, fileKey, Date.now(), fileName) : null;
}

/** What a mutation learns about an upload, wherever it is stored. */
export type UploadedFile =
  | { kind: "r2"; fileKey: string; size: number; sha256: string; contentType: string }
  | { kind: "convex"; storageId: Id<"_storage">; size: number; sha256: string | null; contentType: string };

/**
 * Resolves the `storageId` a client got back from an upload. Uploads are
 * signed R2 receipts; the key must belong to this company and purpose. A plain
 * Convex storage id is refused outside tests (see below).
 */
export async function resolveUpload(
  ctx: QueryCtx | MutationCtx,
  tenantId: Id<"tenants">,
  token: string,
  purpose: FilePurpose,
): Promise<UploadedFile | null> {
  if (token.startsWith(FILE_RECEIPT_PREFIX)) {
    const { secret } = requireFilesConfig();
    const receipt = await readFileReceipt(secret, token);
    if (!receipt || !receipt.key.startsWith(tenantFilePrefix(tenantId)) || filePurposeOf(receipt.key) !== purpose) {
      throw itamError("BAD_REQUEST", "That upload is not valid. Try again.");
    }
    return {
      kind: "r2",
      fileKey: receipt.key,
      size: receipt.size,
      sha256: receipt.sha256,
      contentType: normalizeFileContentType(receipt.contentType),
    };
  }
  // A plain Convex storage id carries no company, so any caller could attach
  // another company's legacy file. Every upload URL Nidus hands out is R2 now,
  // so these are refused unless ITAM_ALLOW_LEGACY_UPLOADS=true (tests only).
  if (process.env.ITAM_ALLOW_LEGACY_UPLOADS !== "true") {
    throw itamError("BAD_REQUEST", "That upload is not valid. Try again.");
  }
  const storageId = ctx.db.system.normalizeId("_storage", token);
  if (!storageId) {
    throw itamError("BAD_REQUEST", "That upload is not valid. Try again.");
  }
  const file = (await ctx.db.system.get(storageId)) as { size: number; sha256?: string; contentType?: string } | null;
  if (!file) {
    return null;
  }
  return {
    kind: "convex",
    storageId,
    size: file.size,
    sha256: file.sha256 ?? null,
    contentType: normalizeFileContentType(file.contentType),
  };
}

/** Fields to write on a row for an upload. */
export function uploadFields(file: UploadedFile): { fileKey: string } | { storageId: Id<"_storage"> } {
  return file.kind === "r2" ? { fileKey: file.fileKey } : { storageId: file.storageId };
}

/** Deletes a stored file; R2 deletes run in a scheduled action. Missing files are ignored. */
export async function deleteStoredFile(
  ctx: MutationCtx,
  ref: { fileKey?: string | null; storageId?: Id<"_storage"> | null },
): Promise<void> {
  if (ref.fileKey) {
    await ctx.scheduler.runAfter(0, internal.files.deleteObjects, { keys: [ref.fileKey], prefixes: [] });
  }
  if (ref.storageId) {
    try {
      await ctx.storage.delete(ref.storageId);
    } catch {
      // Already gone.
    }
  }
}

/** Discards an upload a mutation rejected or did not need. */
export async function discardUploaded(ctx: MutationCtx, file: UploadedFile): Promise<void> {
  await deleteStoredFile(ctx, file.kind === "r2" ? { fileKey: file.fileKey } : { storageId: file.storageId });
}

/** Removes every R2 file a company owns (company deletion). */
export async function deleteTenantFiles(ctx: MutationCtx, tenantId: Id<"tenants">): Promise<void> {
  await ctx.scheduler.runAfter(0, internal.files.deleteObjects, { keys: [], prefixes: [tenantFilePrefix(tenantId)] });
}
