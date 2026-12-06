import { v } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel";
import type { MutationCtx, QueryCtx } from "./_generated/server";
import { mutation, query } from "./_generated/server";
import { requireAnyPermission } from "./lib/access";
import { assertInScope, denialFor, inScope, requireAnyScoped, type LocationScope } from "./lib/locationScope";
import { writeAudit } from "./lib/audit";
import { requireCompanyDoc } from "./lib/company";
import { itamError } from "./lib/errors";
import { internal } from "./_generated/api";
import { ASSET_PHOTO_LIMIT, isAssetPhoto, isHeicType, resolveAssetPreview } from "./lib/photos";
import { attachmentKind } from "./validators";
import {
  deleteStoredFile,
  discardUploaded,
  fileUploadUrl,
  resolveUpload,
  storedFileUrl,
  uploadFields,
} from "./lib/files";

export const generateUploadUrl = mutation({
  args: {},
  handler: async (ctx) => {
    const access = await requireAnyPermission(ctx, ["assets.write", "inventory.write", "assets.assign"]);
    return { uploadUrl: await fileUploadUrl(access.company._id, "photo") };
  },
});

export const record = mutation({
  args: {
    ownerTable: v.union(v.literal("assets"), v.literal("countLines")),
    assetId: v.optional(v.id("assets")),
    countLineId: v.optional(v.id("countLines")),
    /** The `storageId` the upload returned: a signed R2 receipt (or a legacy Convex storage id). */
    storageId: v.string(),
    kind: attachmentKind,
    fileName: v.string(),
    contentType: v.string(),
  },
  handler: async (ctx, args) => {
    const access = await requireAnyScoped(ctx, ["assets.write", "inventory.write", "assets.assign"]);
    const fileName = args.fileName.trim().slice(0, 120);
    const contentType = args.contentType.trim().toLowerCase();
    if (!fileName || contentType.length < 3 || contentType.length > 80) {
      throw itamError("BAD_REQUEST", "A file name and content type are required.");
    }
    if (args.kind === "photo" && !contentType.startsWith("image/")) {
      throw itamError("BAD_REQUEST", "Photos must be images.");
    }
    const ownerId = await ownerInCompany(ctx, access.company._id, args, access.scope);
    const file = await resolveUpload(ctx, access.company._id, args.storageId, "photo");
    if (!file) {
      throw itamError("BAD_REQUEST", "Upload the photo before recording it.");
    }
    if (args.kind === "photo" && file.kind === "r2" && !file.contentType.startsWith("image/")) {
      await discardUploaded(ctx, file);
      throw itamError("BAD_REQUEST", "Photos must be images.");
    }
    const attachmentId = await ctx.db.insert("attachments", {
      tenantId: access.company._id,
      ownerTable: args.ownerTable,
      ownerId,
      ...uploadFields(file),
      kind: args.kind,
      fileName,
      contentType,
      createdByUserId: access.user._id,
      createdAt: Date.now(),
    });
    await writeAudit(ctx, {
      tenantId: access.company._id,
      actorUserId: access.user._id,
      action: "catalog.attachment_recorded",
      entityTable: args.ownerTable,
      entityId: ownerId,
      afterJson: JSON.stringify({ attachmentId, kind: args.kind, fileName }),
    });
    if (args.kind === "photo" && (isHeicType(contentType) || isHeicType(file.contentType))) {
      // Most browsers cannot show HEIC; store a JPEG instead (photoConvert.ts).
      await ctx.scheduler.runAfter(0, internal.photoConvert.convertAttachment, { attachmentId });
    }
    return { attachmentId };
  },
});

export const listForOwner = query({
  args: {
    ownerTable: v.union(v.literal("assets"), v.literal("countLines")),
    assetId: v.optional(v.id("assets")),
    countLineId: v.optional(v.id("countLines")),
  },
  handler: async (ctx, args) => {
    const access = await requireAnyScoped(ctx, ["assets.read", "inventory.read"]);
    const ownerId = await ownerInCompany(ctx, access.company._id, args, access.scope);
    // Newest first, so the gallery and the default preview agree.
    const rows = await ctx.db
      .query("attachments")
      .withIndex("by_company_and_owner", (q) =>
        q.eq("tenantId", access.company._id).eq("ownerTable", args.ownerTable).eq("ownerId", ownerId),
      )
      .order("desc")
      .take(ASSET_PHOTO_LIMIT);
    let preview: Doc<"attachments"> | null = null;
    if (args.ownerTable === "assets" && args.assetId) {
      const asset = await ctx.db.get(args.assetId);
      preview = asset ? await resolveAssetPreview(ctx, asset) : null;
      if (preview && !rows.some((row) => row._id === preview?._id)) {
        // A chosen preview older than the newest page still shows first.
        rows.unshift(preview);
      }
    }
    const attachments = [];
    for (const row of rows) {
      attachments.push({
        id: row._id,
        kind: row.kind,
        fileName: row.fileName,
        contentType: row.contentType,
        url: await storedFileUrl(ctx, row),
        createdAt: row.createdAt,
        isPreview: preview !== null && row._id === preview._id,
      });
    }
    return { attachments, previewAttachmentId: preview?._id ?? null };
  },
});

/**
 * Choose which of an asset's photos is its preview. Same permissions,
 * tenant check, and audit as `record`.
 */
export const setPreview = mutation({
  args: {
    assetId: v.id("assets"),
    attachmentId: v.id("attachments"),
  },
  handler: async (ctx, args) => {
    const access = await requireAnyScoped(ctx, ["assets.write", "inventory.write", "assets.assign"]);
    const asset = await requireCompanyDoc(await ctx.db.get(args.assetId), access.company._id, "Asset was not found.");
    assertInScope(access.scope, asset.locationId, denialFor(access, "attachment.preview_set"), OUT_OF_SCOPE);
    const attachment = await requireCompanyDoc(
      await ctx.db.get(args.attachmentId),
      access.company._id,
      "Photo was not found.",
    );
    if (attachment.ownerTable !== "assets" || attachment.ownerId !== asset._id) {
      throw itamError("BAD_REQUEST", "That photo belongs to a different record.");
    }
    if (!isAssetPhoto(attachment, asset)) {
      throw itamError("BAD_REQUEST", "Only a photo can be the preview.");
    }
    const before = asset.previewAttachmentId ?? null;
    if (before !== attachment._id) {
      await ctx.db.patch(asset._id, { previewAttachmentId: attachment._id, updatedAt: Date.now() });
    }
    await writeAudit(ctx, {
      tenantId: access.company._id,
      actorUserId: access.user._id,
      action: "catalog.attachment_preview_set",
      entityTable: "assets",
      entityId: asset._id,
      beforeJson: JSON.stringify({ previewAttachmentId: before }),
      afterJson: JSON.stringify({ previewAttachmentId: attachment._id }),
    });
    return { previewAttachmentId: attachment._id };
  },
});

/**
 * Remove one of an asset's photos: deletes the row and its stored file. If it
 * was the chosen preview, the preview falls back to the newest photo left.
 * Same permissions, tenant check, and location scope as `record`.
 */
export const remove = mutation({
  args: {
    assetId: v.id("assets"),
    attachmentId: v.id("attachments"),
  },
  handler: async (ctx, args) => {
    const access = await requireAnyScoped(ctx, ["assets.write", "inventory.write", "assets.assign"]);
    const asset = await requireCompanyDoc(await ctx.db.get(args.assetId), access.company._id, "Asset was not found.");
    assertInScope(access.scope, asset.locationId, denialFor(access, "attachment.remove"), OUT_OF_SCOPE);
    const attachment = await requireCompanyDoc(
      await ctx.db.get(args.attachmentId),
      access.company._id,
      "Photo was not found.",
    );
    if (attachment.ownerTable !== "assets" || attachment.ownerId !== asset._id) {
      throw itamError("BAD_REQUEST", "That photo belongs to a different record.");
    }
    await ctx.db.delete(attachment._id);
    await deleteStoredFile(ctx, attachment);
    const wasPreview = asset.previewAttachmentId === attachment._id;
    if (wasPreview) {
      await ctx.db.patch(asset._id, { previewAttachmentId: undefined, updatedAt: Date.now() });
    }
    await writeAudit(ctx, {
      tenantId: access.company._id,
      actorUserId: access.user._id,
      action: "catalog.attachment_removed",
      entityTable: "assets",
      entityId: asset._id,
      beforeJson: JSON.stringify({
        attachmentId: attachment._id,
        kind: attachment.kind,
        fileName: attachment.fileName,
        wasPreview,
      }),
    });
    return { removed: true as const };
  },
});

async function ownerInCompany(
  ctx: QueryCtx | MutationCtx,
  tenantId: Id<"tenants">,
  args: {
    ownerTable: "assets" | "countLines";
    assetId?: Id<"assets">;
    countLineId?: Id<"countLines">;
  },
  scope: LocationScope,
) {
  if (args.ownerTable === "assets") {
    if (!args.assetId) {
      throw itamError("BAD_REQUEST", "An asset id is required.");
    }
    const asset = await requireCompanyDoc(await ctx.db.get(args.assetId), tenantId, "Asset was not found.");
    // Location scope (#66): out-of-scope assets read as missing.
    if (!inScope(scope, asset.locationId)) throw itamError("NOT_FOUND", "Asset was not found.");
    return asset._id;
  }
  if (!args.countLineId) {
    throw itamError("BAD_REQUEST", "A count line id is required.");
  }
  const line = await requireCompanyDoc(
    await ctx.db.get(args.countLineId),
    tenantId,
    "Count line was not found.",
  );
  if (!scope.all) {
    const session = await ctx.db.get(line.sessionId);
    if (!session || !inScope(scope, session.locationId)) throw itamError("NOT_FOUND", "Count line was not found.");
  }
  return line._id;
}

const OUT_OF_SCOPE = "That asset is in a location outside the ones you can work in.";
