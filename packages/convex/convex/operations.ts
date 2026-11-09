import { LIST_CAP } from "@itam/shared";
import type { Doc, Id } from "./_generated/dataModel";
import type { QueryCtx } from "./_generated/server";
import { query } from "./_generated/server";
import { inScope, requireAnyScoped, type LocationScope } from "./lib/locationScope";

export const list = query({
  args: {},
  handler: async (ctx) => {
    const access = await requireAnyScoped(ctx, ["inventory.read", "assets.read"]);
    const tenantId = access.company._id;
    const stockTransfers = await ctx.db
      .query("stockMovements")
      .withIndex("by_company_type_created", (q) => q.eq("tenantId", tenantId).eq("movementType", "transfer"))
      .order("desc")
      .take(LIST_CAP);
    const adjustments = await ctx.db
      .query("stockMovements")
      .withIndex("by_company_type_created", (q) => q.eq("tenantId", tenantId).eq("movementType", "adjustment"))
      .order("desc")
      .take(LIST_CAP);
    const assetTransfers = await ctx.db
      .query("assetTransfers")
      .withIndex("by_company_and_created", (q) => q.eq("tenantId", tenantId))
      .order("desc")
      .take(LIST_CAP);
    // Location scope (#66): only activity that touched one of the caller's locations.
    const touches = (scope: LocationScope, from: Id<"locations"> | undefined, to: Id<"locations"> | undefined) =>
      inScope(scope, from) || inScope(scope, to);
    const mine = <T extends { fromLocationId?: Id<"locations">; toLocationId?: Id<"locations"> }>(rows: T[]) =>
      rows.filter((row) => touches(access.scope, row.fromLocationId, row.toLocationId));
    return {
      stockTransfers: await Promise.all(mine(stockTransfers).map((row) => summarizeMovement(ctx, tenantId, row))),
      adjustments: await Promise.all(mine(adjustments).map((row) => summarizeMovement(ctx, tenantId, row))),
      assetTransfers: await Promise.all(mine(assetTransfers).map((row) => summarizeAssetTransfer(ctx, tenantId, row))),
    };
  },
});

async function summarizeMovement(
  ctx: QueryCtx,
  tenantId: Id<"tenants">,
  row: Doc<"stockMovements">,
) {
  const item = await ctx.db.get(row.stockItemId);
  return {
    id: row._id,
    movementType: row.movementType,
    sku: item && item.tenantId === tenantId ? item.sku : null,
    quantity: row.quantity,
    fromLocationId: row.fromLocationId ?? null,
    toLocationId: row.toLocationId ?? null,
    fromPath: await locationPath(ctx, tenantId, row.fromLocationId),
    toPath: await locationPath(ctx, tenantId, row.toLocationId),
    reason: row.reason ?? null,
    actorUserId: row.actorUserId,
    actorName: await actorName(ctx, tenantId, row.actorUserId),
    createdAt: row.createdAt,
  };
}

async function summarizeAssetTransfer(
  ctx: QueryCtx,
  tenantId: Id<"tenants">,
  row: Doc<"assetTransfers">,
) {
  const asset = await ctx.db.get(row.assetId);
  const assignee = row.assigneeId ? await ctx.db.get(row.assigneeId) : null;
  return {
    id: row._id,
    assetId: row.assetId,
    assetTag: asset && asset.tenantId === tenantId ? asset.assetTag : null,
    fromLocationId: row.fromLocationId ?? null,
    toLocationId: row.toLocationId,
    fromPath: await locationPath(ctx, tenantId, row.fromLocationId),
    toPath: await locationPath(ctx, tenantId, row.toLocationId),
    assigneeId: row.assigneeId ?? null,
    assigneeName: assignee && assignee.tenantId === tenantId ? assignee.displayName : null,
    discrepancy: row.discrepancy ?? false,
    actorUserId: row.actorUserId,
    actorName: await actorName(ctx, tenantId, row.actorUserId),
    createdAt: row.createdAt,
  };
}

async function actorName(ctx: QueryCtx, tenantId: Id<"tenants">, userId: Id<"users">) {
  const user = await ctx.db.get(userId);
  if (!user || user.tenantId !== tenantId) {
    return "Unknown";
  }
  return user.displayName;
}

async function locationPath(
  ctx: QueryCtx,
  tenantId: Id<"tenants">,
  locationId: Id<"locations"> | undefined,
) {
  if (!locationId) {
    return null;
  }
  const location = await ctx.db.get(locationId);
  if (!location || location.tenantId !== tenantId) {
    return null;
  }
  return location.path;
}
