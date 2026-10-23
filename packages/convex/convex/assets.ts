import {
  ASSET_CONDITION_LABELS,
  ASSET_STATUS_LABELS,
  LIST_CAP,
  normalizeSerial,
} from "@itam/shared";
import { v } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel";
import type { QueryCtx } from "./_generated/server";
import { query } from "./_generated/server";
import { requirePermission } from "./lib/access";

async function toListItem(ctx: QueryCtx, asset: Doc<"assets">) {
  const category = await ctx.db.get(asset.categoryId);
  const location = asset.locationId ? await ctx.db.get(asset.locationId) : null;
  return {
    id: asset._id,
    assetTag: asset.assetTag,
    name: asset.name,
    status: asset.status,
    statusLabel: ASSET_STATUS_LABELS[asset.status],
    condition: asset.condition,
    conditionLabel: ASSET_CONDITION_LABELS[asset.condition],
    categoryName: category?.name ?? "Uncategorized",
    locationName: location?.name ?? null,
    assigneeId: asset.assigneeId ?? null,
  };
}

async function loadAssets(ctx: QueryCtx, ids: Id<"assets">[]) {
  const items = [];
  for (const id of ids) {
    const asset = await ctx.db.get(id);
    if (asset && !asset.isArchived) {
      items.push(await toListItem(ctx, asset));
    }
  }
  return items;
}

export const list = query({
  args: {},
  handler: async (ctx) => {
    await requirePermission(ctx, "assets.read");
    const rows = await ctx.db
      .query("assets")
      .withIndex("by_is_archived", (q) => q.eq("isArchived", false))
      .take(LIST_CAP + 1);
    const capped = rows.length > LIST_CAP;
    const assets = [];
    for (const asset of rows.slice(0, LIST_CAP)) {
      assets.push(await toListItem(ctx, asset));
    }
    return { assets, capped };
  },
});

export const getByTag = query({
  args: { assetTag: v.string() },
  handler: async (ctx, args) => {
    await requirePermission(ctx, "assets.read");
    const assetTag = args.assetTag.trim();
    if (!assetTag) {
      return null;
    }
    const asset = await ctx.db
      .query("assets")
      .withIndex("by_asset_tag", (q) => q.eq("assetTag", assetTag))
      .unique();
    if (!asset || asset.isArchived) {
      return null;
    }
    const serials = await ctx.db
      .query("assetSerials")
      .withIndex("by_asset", (q) => q.eq("assetId", asset._id))
      .take(10);
    return {
      ...(await toListItem(ctx, asset)),
      serials: serials.map((serial) => ({
        serialRaw: serial.serialRaw,
        isPrimary: serial.isPrimary,
      })),
    };
  },
});

export const findBySerial = query({
  args: { serial: v.string() },
  handler: async (ctx, args) => {
    await requirePermission(ctx, "assets.read");
    const serialNormalized = normalizeSerial(args.serial);
    if (!serialNormalized) {
      return [];
    }
    const serials = await ctx.db
      .query("assetSerials")
      .withIndex("by_serial_normalized", (q) =>
        q.eq("serialNormalized", serialNormalized),
      )
      .take(10);
    return await loadAssets(
      ctx,
      serials.map((serial) => serial.assetId),
    );
  },
});
