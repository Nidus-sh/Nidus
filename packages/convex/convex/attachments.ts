import { v } from "convex/values";
import type { Id } from "./_generated/dataModel";
import type { MutationCtx, QueryCtx } from "./_generated/server";
import { mutation, query } from "./_generated/server";
import { requireAnyPermission } from "./lib/access";
import { writeAudit } from "./lib/audit";
import { requireCompanyDoc } from "./lib/company";
import { itamError } from "./lib/errors";
import { attachmentKind } from "./validators";

export const generateUploadUrl = mutation({
  args: {},
  handler: async (ctx) => {
    await requireAnyPermission(ctx, ["assets.write", "inventory.write", "assets.assign"]);
    return { uploadUrl: await ctx.storage.generateUploadUrl() };
  },
});

export const record = mutation({
  args: {
    ownerTable: v.union(v.literal("assets"), v.literal("countLines")),
    assetId: v.optional(v.id("assets")),
    countLineId: v.optional(v.id("countLines")),
    storageId: v.id("_storage"),
    kind: attachmentKind,
    fileName: v.string(),
    contentType: v.string(),
  },
  handler: async (ctx, args) => {
    const access = await requireAnyPermission(ctx, ["assets.write", "inventory.write", "assets.assign"]);
    const fileName = args.fileName.trim().slice(0, 120);
    const contentType = args.contentType.trim().toLowerCase();
    if (!fileName || contentType.length < 3 || contentType.length > 80) {
      throw itamError("BAD_REQUEST", "A file name and content type are required.");
    }
    if (args.kind === "photo" && !contentType.startsWith("image/")) {
      throw itamError("BAD_REQUEST", "Condition photos must be images.");
    }
    const ownerId = await ownerInCompany(ctx, access.company._id, args);
    const url = await ctx.storage.getUrl(args.storageId);
    if (!url) {
      throw itamError("BAD_REQUEST", "Upload the photo before recording it.");
    }
    const attachmentId = await ctx.db.insert("attachments", {
      tenantId: access.company._id,
      ownerTable: args.ownerTable,
      ownerId,
      storageId: args.storageId,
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
    const access = await requireAnyPermission(ctx, ["assets.read", "inventory.read"]);
    const ownerId = await ownerInCompany(ctx, access.company._id, args);
    const rows = await ctx.db
      .query("attachments")
      .withIndex("by_company_and_owner", (q) =>
        q.eq("tenantId", access.company._id).eq("ownerTable", args.ownerTable).eq("ownerId", ownerId),
      )
      .take(20);
    const attachments = [];
    for (const row of rows) {
      attachments.push({
        id: row._id,
        kind: row.kind,
        fileName: row.fileName,
        contentType: row.contentType,
        url: row.storageId ? await ctx.storage.getUrl(row.storageId) : null,
        createdAt: row.createdAt,
      });
    }
    return { attachments };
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
) {
  if (args.ownerTable === "assets") {
    if (!args.assetId) {
      throw itamError("BAD_REQUEST", "An asset id is required.");
    }
    const asset = await requireCompanyDoc(await ctx.db.get(args.assetId), tenantId, "Asset was not found.");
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
  return line._id;
}
