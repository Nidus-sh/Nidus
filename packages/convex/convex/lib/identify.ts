import { canonicalAssetTag, canonicalSku, normalizeScanCode, normalizeSerial } from "@itam/shared";
import type { Id } from "../_generated/dataModel";
import { findAssetByTag } from "./assetTags";
import type { MutationCtx, QueryCtx } from "../_generated/server";

type Reader = QueryCtx | MutationCtx;

export type ScanHit =
  | { kind: "asset"; assetId: Id<"assets">; assetTag: string; name: string }
  | { kind: "stock"; stockItemId: Id<"stockItems">; sku: string; name: string }
  | { kind: "location"; locationId: Id<"locations">; code: string; name: string };

/**
 * Read-only lookup. A scan never inserts an asset, stock item, or location.
 */
export async function identifyInCompany(ctx: Reader, tenantId: Id<"tenants">, raw: string) {
  // Same normalizer the mobile scanner uses: strips control characters,
  // AIM prefixes, and wrapping quotes; uppercases; rejects > 80 chars.
  const trimmed = normalizeScanCode(raw);
  if (!trimmed) {
    return [] as ScanHit[];
  }
  const upper = trimmed.toUpperCase();
  if (upper.startsWith("LOC:")) {
    return await locationsByCode(ctx, tenantId, upper.slice(4).trim());
  }
  if (upper.startsWith("SKU:")) {
    return await stockBySku(ctx, tenantId, upper.slice(4).trim());
  }

  const hits: ScanHit[] = [];
  const tag = canonicalAssetTag(trimmed);
  if (tag) {
    // Current tag, else a tag the asset had before a rename (old labels).
    const asset = (await findAssetByTag(ctx, tenantId, tag))?.asset;
    if (asset && !asset.isArchived) {
      hits.push({ kind: "asset", assetId: asset._id, assetTag: asset.assetTag, name: asset.name });
    }
  }
  const serial = normalizeSerial(trimmed);
  if (serial) {
    const serials = await ctx.db
      .query("assetSerials")
      .withIndex("by_company_and_serial", (q) =>
        q.eq("tenantId", tenantId).eq("serialNormalized", serial),
      )
      .take(8);
    for (const row of serials) {
      const asset = await ctx.db.get(row.assetId);
      if (!asset || asset.tenantId !== tenantId || asset.isArchived) {
        continue;
      }
      if (!hits.some((hit) => hit.kind === "asset" && hit.assetId === asset._id)) {
        hits.push({ kind: "asset", assetId: asset._id, assetTag: asset.assetTag, name: asset.name });
      }
    }
  }
  hits.push(...(await stockBySku(ctx, tenantId, trimmed)));
  hits.push(...(await locationsByCode(ctx, tenantId, upper)));
  return hits.slice(0, 8);
}

async function stockBySku(ctx: Reader, tenantId: Id<"tenants">, raw: string) {
  const sku = canonicalSku(raw);
  if (!sku) {
    return [] as ScanHit[];
  }
  const item = await ctx.db
    .query("stockItems")
    .withIndex("by_company_and_sku", (q) => q.eq("tenantId", tenantId).eq("sku", sku))
    .unique();
  if (!item || item.isArchived) {
    return [];
  }
  return [{ kind: "stock" as const, stockItemId: item._id, sku: item.sku, name: item.name }];
}

async function locationsByCode(ctx: Reader, tenantId: Id<"tenants">, code: string) {
  const normalized = code.trim().toUpperCase();
  if (!/^[A-Z0-9][A-Z0-9_-]{0,31}$/.test(normalized)) {
    return [] as ScanHit[];
  }
  const location = await ctx.db
    .query("locations")
    .withIndex("by_company_and_code", (q) => q.eq("tenantId", tenantId).eq("code", normalized))
    .unique();
  if (!location || location.isArchived) {
    return [];
  }
  return [
    {
      kind: "location" as const,
      locationId: location._id,
      code: location.code ?? normalized,
      name: location.name,
    },
  ];
}
