import { ASSET_TAG_MAX, canonicalAssetTag } from "@itam/shared";
import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import { writeAudit } from "./audit";
import { itamError } from "./errors";

type Reader = QueryCtx | MutationCtx;

/**
 * Validate a tag a person typed. Trimmed, non-empty, at most
 * ASSET_TAG_MAX characters, and the canonical tag alphabet. Tags are stored
 * uppercase, so uniqueness is case-insensitive by construction.
 */
export function requireNewAssetTag(raw: string) {
  const trimmed = raw.trim();
  if (!trimmed) {
    throw itamError("BAD_REQUEST", "Enter an asset tag.");
  }
  if (trimmed.length > ASSET_TAG_MAX) {
    throw itamError("BAD_REQUEST", `Asset tags are ${ASSET_TAG_MAX} characters or fewer.`);
  }
  const tag = canonicalAssetTag(trimmed);
  if (!tag) {
    throw itamError("BAD_REQUEST", "Asset tags use letters, numbers, and . _ / -.");
  }
  return tag;
}

/** The asset currently carrying this canonical tag, if any. */
async function currentHolder(ctx: Reader, tenantId: Id<"tenants">, tag: string) {
  return await ctx.db
    .query("assets")
    .withIndex("by_company_and_tag", (q) => q.eq("tenantId", tenantId).eq("assetTag", tag))
    .first();
}

async function aliasRow(ctx: Reader, tenantId: Id<"tenants">, tag: string) {
  return await ctx.db
    .query("assetTagAliases")
    .withIndex("by_company_and_tag", (q) => q.eq("tenantId", tenantId).eq("tag", tag))
    .first();
}

/**
 * Resolve a canonical tag to an asset: its current tag first, then a tag it
 * used before (so labels printed before a rename still scan). Returns the
 * asset doc (archived included; callers decide) and whether an alias hit.
 */
export async function findAssetByTag(ctx: Reader, tenantId: Id<"tenants">, tag: string) {
  const current = await currentHolder(ctx, tenantId, tag);
  if (current) {
    return { asset: current, viaAlias: false as const };
  }
  const alias = await aliasRow(ctx, tenantId, tag);
  if (!alias) {
    return null;
  }
  const asset = await ctx.db.get(alias.assetId);
  if (!asset || asset.tenantId !== tenantId) {
    return null;
  }
  return { asset, viaAlias: true as const };
}

/**
 * Throws a CONFLICT error when the tag is the current tag of another asset,
 * or an old tag of another asset (its printed labels still point there).
 * An asset may take back one of its own old tags.
 */
export async function assertAssetTagAvailable(
  ctx: Reader,
  tenantId: Id<"tenants">,
  tag: string,
  forAssetId?: Id<"assets">,
) {
  const holder = await currentHolder(ctx, tenantId, tag);
  if (holder && holder._id !== forAssetId) {
    throw itamError("CONFLICT", `Asset tag ${tag} is already used by "${holder.name}" in this company.`);
  }
  const alias = await aliasRow(ctx, tenantId, tag);
  if (alias && alias.assetId !== forAssetId) {
    const owner = await ctx.db.get(alias.assetId);
    const label = owner && owner.tenantId === tenantId ? `"${owner.name}"` : "another asset";
    throw itamError(
      "CONFLICT",
      `Asset tag ${tag} was used by ${label} before, and its old labels still scan to it. Choose another tag.`,
    );
  }
}

/** True when the tag is free for a new asset (no current or old holder). */
export async function isAssetTagFree(ctx: Reader, tenantId: Id<"tenants">, tag: string) {
  return !(await currentHolder(ctx, tenantId, tag)) && !(await aliasRow(ctx, tenantId, tag));
}

/**
 * Change an asset's tag. Keeps the old tag as an alias so printed labels
 * keep resolving, rebuilds the tag inside searchText, and writes
 * `asset.tag_changed` with the old and new tag. Returns false when the tag
 * did not change.
 */
export async function changeAssetTag(
  ctx: MutationCtx,
  args: { asset: Doc<"assets">; nextTag: string; actorUserId?: Id<"users">; now: number },
) {
  const { asset, nextTag, now } = args;
  if (asset.assetTag === nextTag) {
    return false;
  }
  await assertAssetTagAvailable(ctx, asset.tenantId, nextTag, asset._id);
  // Taking back one of its own old tags: that alias is the live tag again.
  const reclaimed = await aliasRow(ctx, asset.tenantId, nextTag);
  if (reclaimed && reclaimed.assetId === asset._id) {
    await ctx.db.delete(reclaimed._id);
  }
  const existingOld = await aliasRow(ctx, asset.tenantId, asset.assetTag);
  if (!existingOld) {
    await ctx.db.insert("assetTagAliases", {
      tenantId: asset.tenantId,
      assetId: asset._id,
      tag: asset.assetTag,
      retiredAt: now,
      ...(args.actorUserId ? { retiredByUserId: args.actorUserId } : {}),
    });
  }
  await ctx.db.patch(asset._id, {
    assetTag: nextTag,
    searchText: replaceLeadingTag(asset.searchText, asset.assetTag, nextTag),
    updatedAt: now,
  });
  await writeAudit(ctx, {
    tenantId: asset.tenantId,
    ...(args.actorUserId ? { actorUserId: args.actorUserId } : {}),
    action: "asset.tag_changed",
    entityTable: "assets",
    entityId: asset._id,
    beforeJson: JSON.stringify({ assetTag: asset.assetTag }),
    afterJson: JSON.stringify({ assetTag: nextTag }),
  });
  return true;
}

function replaceLeadingTag(searchText: string, oldTag: string, nextTag: string) {
  if (searchText.startsWith(oldTag)) {
    return `${nextTag}${searchText.slice(oldTag.length)}`.slice(0, 800);
  }
  return `${nextTag} ${searchText}`.slice(0, 800);
}

/** Old tags of one asset, newest first (for the detail page). */
export async function listAssetTagAliases(ctx: Reader, assetId: Id<"assets">) {
  const rows = await ctx.db
    .query("assetTagAliases")
    .withIndex("by_asset", (q) => q.eq("assetId", assetId))
    .take(50);
  return rows.sort((a, b) => b.retiredAt - a.retiredAt).map((row) => ({ tag: row.tag, retiredAt: row.retiredAt }));
}

/**
 * Tag for a new asset made from an Intune device: the device name the
 * candidate carries (deviceName → managedDeviceName → "model serial", see
 * intuneDeviceName), in the tag alphabet. Null when there is no usable name
 * so the caller falls back to a generated tag.
 */
export function intuneTagBase(displayName: string | undefined) {
  if (!displayName || displayName.trim() === "" || displayName.trim() === "Unnamed device") {
    return null;
  }
  const ascii = displayName.normalize("NFKD").replace(/[\u0300-\u036f]/g, "");
  const body = ascii
    .toUpperCase()
    .replace(/[^A-Z0-9._/-]+/g, "-")
    .replace(/-{2,}/g, "-")
    .replace(/^[^A-Z0-9]+/, "")
    .replace(/[-._/]+$/, "");
  return body ? body.slice(0, ASSET_TAG_MAX).replace(/[-._/]+$/, "") || null : null;
}

/** `BASE`, then `BASE-2`, `BASE-3`…, each at most ASSET_TAG_MAX long. */
export function suffixedTag(base: string, suffix: number) {
  if (suffix <= 1) {
    return base.slice(0, ASSET_TAG_MAX);
  }
  const tail = `-${suffix}`;
  return `${base.slice(0, ASSET_TAG_MAX - tail.length).replace(/[-._/]+$/, "")}${tail}`;
}

/**
 * `count` free tags for new assets made from a stock item: BASE-0001,
 * BASE-0002… continuing after the highest BASE-n already used. BASE is the
 * stock SKU in the tag alphabet (else ASSET). A tag still has to pass
 * createAssetAs, so a race only fails that save.
 */
export async function nextFreeAssetTags(ctx: Reader, tenantId: Id<"tenants">, rawBase: string, count: number) {
  const width = 4;
  const base =
    (canonicalAssetTag(rawBase.replace(/[^A-Za-z0-9._/-]+/g, "-")) ?? "")
      .replace(/[-._/]+$/, "")
      .slice(0, ASSET_TAG_MAX - width - 1) || "ASSET";
  const prefix = `${base}-`;
  const highest = await ctx.db
    .query("assets")
    .withIndex("by_company_and_tag", (q) =>
      q.eq("tenantId", tenantId).gte("assetTag", prefix).lt("assetTag", `${prefix}￿`),
    )
    .order("desc")
    .take(20);
  let next = 1;
  for (const row of highest) {
    const tail = row.assetTag.slice(prefix.length);
    if (/^\d+$/.test(tail)) {
      next = Math.max(next, Number(tail) + 1);
    }
  }
  const tags: string[] = [];
  for (let guard = 0; tags.length < count && guard < count + 200; guard += 1, next += 1) {
    const tag = `${prefix}${String(next).padStart(width, "0")}`;
    if (tag.length <= ASSET_TAG_MAX && (await isAssetTagFree(ctx, tenantId, tag))) {
      tags.push(tag);
    }
  }
  return tags;
}
