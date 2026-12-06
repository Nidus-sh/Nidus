import type { Doc } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";

type Reader = QueryCtx | MutationCtx;

/** Newest attachments read for an asset's gallery. */
export const ASSET_PHOTO_LIMIT = 20;

export function isAssetPhoto(row: Doc<"attachments"> | null, asset: Doc<"assets">): row is Doc<"attachments"> {
  return (
    row !== null &&
    row.tenantId === asset.tenantId &&
    row.ownerTable === "assets" &&
    row.ownerId === asset._id &&
    row.kind === "photo"
  );
}

/**
 * The asset's preview photo: the chosen one if it is still one of this
 * asset's photos, otherwise the newest photo, otherwise null.
 */
export async function resolveAssetPreview(ctx: Reader, asset: Doc<"assets">) {
  if (asset.previewAttachmentId) {
    const chosen = await ctx.db.get(asset.previewAttachmentId);
    if (isAssetPhoto(chosen, asset)) {
      return chosen;
    }
  }
  const newest = await ctx.db
    .query("attachments")
    .withIndex("by_company_and_owner", (q) =>
      q.eq("tenantId", asset.tenantId).eq("ownerTable", "assets").eq("ownerId", asset._id),
    )
    .order("desc")
    .take(ASSET_PHOTO_LIMIT);
  return newest.find((row) => row.kind === "photo") ?? null;
}

/** Photo types most browsers cannot show; stored ones are converted to JPEG (photoConvert.ts). */
const HEIC_TYPES = new Set(["image/heic", "image/heif", "image/heic-sequence", "image/heif-sequence"]);

export function isHeicType(contentType: string | undefined | null): boolean {
  return HEIC_TYPES.has((contentType ?? "").split(";")[0]!.trim().toLowerCase());
}

/** `IMG_0042.HEIC` → `IMG_0042.jpg`. */
export function jpegFileName(fileName: string): string {
  return `${fileName.replace(/\.[^.]+$/, "") || "photo"}.jpg`.slice(0, 120);
}
