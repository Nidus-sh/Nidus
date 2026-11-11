import { v } from "convex/values";
import type { Id } from "./_generated/dataModel";
import { internalMutation, internalQuery } from "./_generated/server";
import { writeAudit } from "./lib/audit";
import { deleteStoredFile } from "./lib/files";
import { isHeicType, jpegFileName } from "./lib/photos";

/**
 * Database side of the HEIC → JPEG photo converter (the Node action is in
 * photoConvert.ts). Only photos are converted; the attachment keeps its id,
 * owner and preview status, and only its file, type and name change.
 */

export type HeicSource = {
  attachmentId: Id<"attachments">;
  tenantId: Id<"tenants">;
  fileKey: string | null;
  storageId: Id<"_storage"> | null;
};

/** The photo's stored HEIC file, or null when it is gone or no longer HEIC. */
export const heicSource = internalQuery({
  args: { attachmentId: v.id("attachments") },
  handler: async (ctx, args): Promise<HeicSource | null> => {
    const row = await ctx.db.get(args.attachmentId);
    if (!row || row.kind !== "photo" || !isHeicType(row.contentType) || (!row.fileKey && !row.storageId)) {
      return null;
    }
    return {
      attachmentId: row._id,
      tenantId: row.tenantId,
      fileKey: row.fileKey ?? null,
      storageId: row.storageId ?? null,
    };
  },
});

const BATCH = 10;

/** Next HEIC photos to convert, across all companies. */
export const heicBatch = internalQuery({
  args: { skip: v.array(v.id("attachments")) },
  handler: async (ctx, args): Promise<Id<"attachments">[]> => {
    const skip = new Set<string>(args.skip);
    const out: Id<"attachments">[] = [];
    for await (const row of ctx.db.query("attachments")) {
      if (row.kind === "photo" && isHeicType(row.contentType) && !skip.has(row._id)) {
        out.push(row._id);
        if (out.length >= BATCH) break;
      }
    }
    return out;
  },
});

/**
 * Points the photo at its JPEG copy and deletes the HEIC file. If the photo
 * was removed or changed while converting, the new copy is discarded instead.
 */
export const adoptConverted = internalMutation({
  args: {
    attachmentId: v.id("attachments"),
    fromFileKey: v.union(v.string(), v.null()),
    fromStorageId: v.union(v.id("_storage"), v.null()),
    fileKey: v.string(),
  },
  handler: async (ctx, args): Promise<{ adopted: boolean }> => {
    const row = await ctx.db.get(args.attachmentId);
    const unchanged =
      row !== null &&
      isHeicType(row.contentType) &&
      (row.fileKey ?? null) === args.fromFileKey &&
      (row.storageId ?? null) === args.fromStorageId;
    if (!unchanged) {
      await deleteStoredFile(ctx, { fileKey: args.fileKey });
      return { adopted: false };
    }
    await ctx.db.patch(row._id, {
      fileKey: args.fileKey,
      storageId: undefined,
      contentType: "image/jpeg",
      fileName: jpegFileName(row.fileName),
    });
    await deleteStoredFile(ctx, { fileKey: args.fromFileKey, storageId: args.fromStorageId });
    await writeAudit(ctx, {
      tenantId: row.tenantId,
      action: "catalog.attachment_converted",
      entityTable: row.ownerTable,
      entityId: row.ownerId,
      beforeJson: JSON.stringify({ attachmentId: row._id, contentType: row.contentType, fileName: row.fileName }),
      afterJson: JSON.stringify({ attachmentId: row._id, contentType: "image/jpeg", fileName: jpegFileName(row.fileName) }),
    });
    return { adopted: true };
  },
});
