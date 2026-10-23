import type { DiscrepancySource } from "@itam/shared";
import type { Id } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";
import { writeAudit } from "./audit";

export async function findDiscrepancyByKey(
  ctx: MutationCtx,
  tenantId: Id<"tenants">,
  idempotencyKey: string | null,
) {
  if (!idempotencyKey) {
    return null;
  }
  return await ctx.db
    .query("discrepancies")
    .withIndex("by_company_and_idempotency", (q) =>
      q.eq("tenantId", tenantId).eq("idempotencyKey", idempotencyKey),
    )
    .unique();
}

export async function recordDiscrepancy(
  ctx: MutationCtx,
  args: {
    tenantId: Id<"tenants">;
    actorUserId: Id<"users">;
    source: DiscrepancySource;
    expected: unknown;
    actual: unknown;
    note?: string;
    idempotencyKey?: string;
    countSessionId?: Id<"countSessions">;
    countLineId?: Id<"countLines">;
    stockMovementId?: Id<"stockMovements">;
    assetTransferId?: Id<"assetTransfers">;
    assetId?: Id<"assets">;
    stockItemId?: Id<"stockItems">;
    locationId?: Id<"locations">;
  },
) {
  const now = Date.now();
  const note = args.note?.trim().slice(0, 200);
  const discrepancyId = await ctx.db.insert("discrepancies", {
    tenantId: args.tenantId,
    source: args.source,
    status: "open",
    expectedJson: JSON.stringify(args.expected),
    actualJson: JSON.stringify(args.actual),
    actorUserId: args.actorUserId,
    createdAt: now,
    ...(note ? { note } : {}),
    ...(args.idempotencyKey ? { idempotencyKey: args.idempotencyKey } : {}),
    ...(args.countSessionId ? { countSessionId: args.countSessionId } : {}),
    ...(args.countLineId ? { countLineId: args.countLineId } : {}),
    ...(args.stockMovementId ? { stockMovementId: args.stockMovementId } : {}),
    ...(args.assetTransferId ? { assetTransferId: args.assetTransferId } : {}),
    ...(args.assetId ? { assetId: args.assetId } : {}),
    ...(args.stockItemId ? { stockItemId: args.stockItemId } : {}),
    ...(args.locationId ? { locationId: args.locationId } : {}),
  });
  await writeAudit(ctx, {
    tenantId: args.tenantId,
    actorUserId: args.actorUserId,
    action: "inventory.discrepancy_recorded",
    entityTable: "discrepancies",
    entityId: discrepancyId,
    afterJson: JSON.stringify({
      source: args.source,
      expected: args.expected,
      actual: args.actual,
    }),
  });
  return discrepancyId;
}
