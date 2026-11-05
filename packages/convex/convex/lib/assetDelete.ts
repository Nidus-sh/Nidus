import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";
import { DISCOVERY_DEVICE_CAP } from "./discoveryModel";

/**
 * Upper bound per dependent table. An asset with more history than this is
 * not deleted in one mutation; the caller gets a clear error and can archive.
 */
export const ASSET_DELETE_ROW_CAP = 400;

export type AssetDeleteCounts = {
  serials: number;
  photos: number;
  transfers: number;
  assignments: number;
  acknowledgments: number;
  ticketLinks: number;
  reliabilityReviews: number;
  sourceRecordsUnlinked: number;
  discoveryReturned: number;
  invoiceLinks: number;
};

type Released = {
  candidateId: Id<"discoveryCandidates">;
  source: string;
  externalId: string;
  status: Doc<"discoveryCandidates">["status"];
  absent: boolean;
};

class TooMuchHistory extends Error {}

async function capped<T>(rows: Promise<T[]>): Promise<T[]> {
  const list = await rows;
  if (list.length > ASSET_DELETE_ROW_CAP) {
    throw new TooMuchHistory();
  }
  return list;
}

export function isTooMuchHistory(error: unknown) {
  return error instanceof TooMuchHistory;
}

const REVIEW_FLAGS = (flag: string) =>
  flag === "serial_ambiguous" || flag.startsWith("disagree:") || flag.startsWith("asset_field:");

/**
 * Hard-delete one asset and the rows that only exist for it. Ledger-style
 * history owned by another record (count lines, discrepancies, the audit
 * log, discovery approvals) keeps its asset id as a historical reference;
 * their readers already treat a missing asset as null.
 *
 * Discovery: every source record linked to the asset is unlinked, and every
 * candidate that was approved into, or proposed for, the asset returns to
 * review with `requiresReview` so auto-approve cannot recreate it.
 */
export async function deleteAssetCascade(ctx: MutationCtx, asset: Doc<"assets">, now: number) {
  const tenantId = asset.tenantId;
  const counts: AssetDeleteCounts = {
    serials: 0,
    photos: 0,
    transfers: 0,
    assignments: 0,
    acknowledgments: 0,
    ticketLinks: 0,
    reliabilityReviews: 0,
    sourceRecordsUnlinked: 0,
    discoveryReturned: 0,
    invoiceLinks: 0,
  };

  const serials = await capped(
    ctx.db.query("assetSerials").withIndex("by_asset", (q) => q.eq("assetId", asset._id)).take(ASSET_DELETE_ROW_CAP + 1),
  );
  const attachments = await capped(
    ctx.db
      .query("attachments")
      .withIndex("by_company_and_owner", (q) =>
        q.eq("tenantId", tenantId).eq("ownerTable", "assets").eq("ownerId", asset._id),
      )
      .take(ASSET_DELETE_ROW_CAP + 1),
  );
  const transfers = await capped(
    ctx.db.query("assetTransfers").withIndex("by_asset", (q) => q.eq("assetId", asset._id)).take(ASSET_DELETE_ROW_CAP + 1),
  );
  const assignments = await capped(
    ctx.db
      .query("custodyAssignments")
      .withIndex("by_asset", (q) => q.eq("assetId", asset._id))
      .take(ASSET_DELETE_ROW_CAP + 1),
  );
  const ticketLinks = await capped(
    ctx.db.query("ticketAssetLinks").withIndex("by_asset", (q) => q.eq("assetId", asset._id)).take(ASSET_DELETE_ROW_CAP + 1),
  );
  const reviews = await capped(
    ctx.db
      .query("reliabilityReviews")
      .withIndex("by_asset", (q) => q.eq("assetId", asset._id))
      .take(ASSET_DELETE_ROW_CAP + 1),
  );
  const sourceRecords = await capped(
    ctx.db
      .query("assetSourceRecords")
      .withIndex("by_asset", (q) => q.eq("assetId", asset._id))
      .take(ASSET_DELETE_ROW_CAP + 1),
  );

  const tagAliases = await capped(
    ctx.db.query("assetTagAliases").withIndex("by_asset", (q) => q.eq("assetId", asset._id)).take(ASSET_DELETE_ROW_CAP + 1),
  );
  const invoiceLinks = await capped(
    ctx.db
      .query("invoiceAssetLinks")
      .withIndex("by_company_and_asset", (q) => q.eq("tenantId", tenantId).eq("assetId", asset._id))
      .take(ASSET_DELETE_ROW_CAP + 1),
  );

  const mine = <T extends { tenantId: Id<"tenants"> }>(rows: T[]) => rows.filter((row) => row.tenantId === tenantId);

  // Old tags are released with the asset so a new asset may use them.
  for (const alias of mine(tagAliases)) {
    await ctx.db.delete(alias._id);
  }
  for (const serial of mine(serials)) {
    await ctx.db.delete(serial._id);
    counts.serials += 1;
  }
  for (const attachment of mine(attachments)) {
    if (attachment.storageId) {
      // A storage file that is already gone must not block the delete.
      try {
        await ctx.storage.delete(attachment.storageId);
      } catch {
        // ignore
      }
    }
    await ctx.db.delete(attachment._id);
    counts.photos += 1;
  }
  for (const transfer of mine(transfers)) {
    await ctx.db.delete(transfer._id);
    counts.transfers += 1;
  }
  for (const assignment of mine(assignments)) {
    const acks = await capped(
      ctx.db
        .query("acknowledgments")
        .withIndex("by_assignment", (q) => q.eq("custodyAssignmentId", assignment._id))
        .take(ASSET_DELETE_ROW_CAP + 1),
    );
    for (const ack of mine(acks)) {
      await ctx.db.delete(ack._id);
      counts.acknowledgments += 1;
    }
    await ctx.db.delete(assignment._id);
    counts.assignments += 1;
  }
  for (const link of mine(ticketLinks)) {
    await ctx.db.delete(link._id);
    counts.ticketLinks += 1;
  }
  for (const link of mine(invoiceLinks)) {
    await ctx.db.delete(link._id);
    counts.invoiceLinks += 1;
  }
  for (const review of mine(reviews)) {
    await ctx.db.delete(review._id);
    counts.reliabilityReviews += 1;
  }

  const released = await releaseDiscovery(ctx, asset, mine(sourceRecords), now);
  counts.sourceRecordsUnlinked = mine(sourceRecords).length;
  counts.discoveryReturned = released.length;

  await ctx.db.delete(asset._id);
  return { counts, released };
}

async function releaseDiscovery(
  ctx: MutationCtx,
  asset: Doc<"assets">,
  sourceRecords: Array<Doc<"assetSourceRecords">>,
  now: number,
): Promise<Released[]> {
  const tenantId = asset.tenantId;
  const linkedKeys = new Set<string>();
  for (const record of sourceRecords) {
    linkedKeys.add(`${record.source}:${record.externalId}`);
    await ctx.db.patch(record._id, { assetId: undefined });
  }
  const candidates = await ctx.db
    .query("discoveryCandidates")
    .withIndex("by_company_and_status", (q) => q.eq("tenantId", tenantId))
    .take(DISCOVERY_DEVICE_CAP * 4);
  const released: Released[] = [];
  for (const candidate of candidates) {
    const linked = linkedKeys.has(`${candidate.source}:${candidate.externalId}`);
    const proposed = candidate.proposedAssetId === asset._id;
    if (!linked && !proposed) {
      continue;
    }
    const conflictFlags = candidate.conflictFlags.filter((flag) => !flag.startsWith("asset_field:"));
    if (candidate.status === "ignored" && !linked) {
      // A person ignored this device. Only drop the dead proposal.
      await ctx.db.patch(candidate._id, { proposedAssetId: undefined, conflictFlags });
      continue;
    }
    const status = conflictFlags.some(REVIEW_FLAGS) ? "conflict" : "pending";
    await ctx.db.patch(candidate._id, {
      status,
      proposedAssetId: undefined,
      conflictFlags,
      requiresReview: true,
      assetDeletedAt: now,
    });
    released.push({
      candidateId: candidate._id,
      source: candidate.source,
      externalId: candidate.externalId,
      status,
      absent: candidate.absentSince !== undefined,
    });
  }
  return released;
}
