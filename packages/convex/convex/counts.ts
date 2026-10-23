import { LIST_CAP, type AssetCondition } from "@itam/shared";
import { v } from "convex/values";
import type { Id } from "./_generated/dataModel";
import { mutation, query } from "./_generated/server";
import { requireAnyPermission } from "./lib/access";
import { writeAudit } from "./lib/audit";
import { requireCompanyDoc } from "./lib/company";
import { itamError } from "./lib/errors";
import { identifyInCompany, type ScanHit } from "./lib/identify";
import { applyStockMovement } from "./stock";
import { assetCondition } from "./validators";

const lineInput = v.object({
  clientLineKey: v.string(),
  scannedCode: v.string(),
  countedQuantity: v.number(),
  condition: v.optional(assetCondition),
  note: v.optional(v.string()),
});

export const list = query({
  args: {},
  handler: async (ctx) => {
    const access = await requireAnyPermission(ctx, ["inventory.read", "assets.read"]);
    const rows = await ctx.db
      .query("countSessions")
      .withIndex("by_company_and_status", (q) => q.eq("tenantId", access.company._id).eq("status", "synced"))
      .take(LIST_CAP);
    return {
      sessions: rows.map((row) => ({
        id: row._id,
        clientSessionKey: row.clientSessionKey,
        locationId: row.locationId ?? null,
        status: row.status,
        note: row.note ?? null,
        openedAt: row.openedAt,
        syncedAt: row.syncedAt ?? null,
      })),
    };
  },
});

export const get = query({
  args: { sessionId: v.id("countSessions") },
  handler: async (ctx, args) => {
    const access = await requireAnyPermission(ctx, ["inventory.read", "assets.read"]);
    const session = await requireCompanyDoc(
      await ctx.db.get(args.sessionId),
      access.company._id,
      "Count session was not found.",
    );
    const lines = await ctx.db
      .query("countLines")
      .withIndex("by_session", (q) => q.eq("sessionId", session._id))
      .take(LIST_CAP);
    return {
      id: session._id,
      clientSessionKey: session.clientSessionKey,
      status: session.status,
      note: session.note ?? null,
      lines: lines
        .filter((line) => line.tenantId === session.tenantId)
        .map((line) => ({
          id: line._id,
          clientLineKey: line.clientLineKey,
          scannedCode: line.scannedCode,
          kind: line.kind,
          assetId: line.assetId ?? null,
          stockItemId: line.stockItemId ?? null,
          countedQuantity: line.countedQuantity,
          expectedQuantity: line.expectedQuantity ?? null,
          discrepancy: line.discrepancy,
          condition: line.condition ?? null,
          note: line.note ?? null,
        })),
    };
  },
});

export const sync = mutation({
  args: {
    clientSessionKey: v.string(),
    locationId: v.optional(v.id("locations")),
    locationCode: v.optional(v.string()),
    note: v.optional(v.string()),
    lines: v.array(lineInput),
  },
  handler: async (ctx, args) => {
    const access = await requireAnyPermission(ctx, ["inventory.write", "assets.write"]);
    const clientSessionKey = requireKey(args.clientSessionKey, "Session key");
    if (args.lines.length > 40) {
      throw itamError("BAD_REQUEST", "Sync at most 40 count lines at a time.");
    }
    let locationId = args.locationId;
    if (args.locationCode?.trim()) {
      const matches = await identifyInCompany(
        ctx,
        access.company._id,
        `LOC:${args.locationCode.trim()}`,
      );
      const location = matches.find((hit) => hit.kind === "location");
      if (!location || location.kind !== "location") {
        throw itamError("BAD_REQUEST", "That location code is not in this company.");
      }
      locationId = location.locationId;
    }
    if (locationId) {
      const location = await requireCompanyDoc(
        await ctx.db.get(locationId),
        access.company._id,
        "Location was not found.",
      );
      if (location.isArchived) {
        throw itamError("BAD_REQUEST", "That location is archived.");
      }
      locationId = location._id;
    }

    const now = Date.now();
    const existing = await ctx.db
      .query("countSessions")
      .withIndex("by_company_and_client_key", (q) =>
        q.eq("tenantId", access.company._id).eq("clientSessionKey", clientSessionKey),
      )
      .unique();
    const sessionId =
      existing?._id ??
      (await ctx.db.insert("countSessions", {
        tenantId: access.company._id,
        clientSessionKey,
        status: "open",
        startedByUserId: access.user._id,
        openedAt: now,
        ...(locationId ? { locationId } : {}),
        ...(args.note?.trim() ? { note: args.note.trim().slice(0, 200) } : {}),
      }));

    let applied = 0;
    let skipped = 0;
    let unresolved = 0;
    for (const line of args.lines) {
      const clientLineKey = requireKey(line.clientLineKey, "Line key");
      const prior = await ctx.db
        .query("countLines")
        .withIndex("by_company_session_line", (q) =>
          q.eq("tenantId", access.company._id).eq("sessionId", sessionId).eq("clientLineKey", clientLineKey),
        )
        .unique();
      if (prior) {
        skipped += 1;
        continue;
      }
      const outcome = await applyLine(ctx, {
        tenantId: access.company._id,
        actorUserId: access.user._id,
        sessionId,
        locationId,
        canWriteAssets: access.permissions.includes("assets.write"),
        canWriteInventory: access.permissions.includes("inventory.write"),
        clientLineKey,
        scannedCode: line.scannedCode.trim().slice(0, 80),
        countedQuantity: requireCount(line.countedQuantity),
        condition: line.condition,
        note: line.note?.trim().slice(0, 200),
        now,
      });
      applied += 1;
      if (outcome === "unresolved") {
        unresolved += 1;
      }
    }

    await ctx.db.patch(sessionId, {
      status: "synced",
      syncedAt: now,
      ...(locationId ? { locationId } : {}),
    });
    await writeAudit(ctx, {
      tenantId: access.company._id,
      actorUserId: access.user._id,
      action: "inventory.count_synced",
      entityTable: "countSessions",
      entityId: sessionId,
      afterJson: JSON.stringify({ applied, skipped, unresolved }),
    });
    return { sessionId, applied, skipped, unresolved };
  },
});

async function applyLine(
  ctx: Parameters<typeof applyStockMovement>[0],
  args: {
    tenantId: Id<"tenants">;
    actorUserId: Id<"users">;
    sessionId: Id<"countSessions">;
    locationId?: Id<"locations">;
    canWriteAssets: boolean;
    canWriteInventory: boolean;
    clientLineKey: string;
    scannedCode: string;
    countedQuantity: number;
    condition?: AssetCondition;
    note?: string;
    now: number;
  },
) {
  const hits = await identifyInCompany(ctx, args.tenantId, args.scannedCode);
  const assets = hits.filter((hit) => hit.kind === "asset");
  const stock = hits.filter((hit) => hit.kind === "stock");
  let kind: "asset" | "stock" | "unresolved" = "unresolved";
  let assetId: Id<"assets"> | undefined;
  let stockItemId: Id<"stockItems"> | undefined;
  let expectedQuantity: number | undefined;
  let note = args.note;
  let discrepancy = true;

  if (assets.length === 1 && stock.length === 0) {
    const hit = assets[0] as Extract<ScanHit, { kind: "asset" }>;
    kind = "asset";
    assetId = hit.assetId;
    discrepancy = args.countedQuantity !== 1;
    const asset = await ctx.db.get(hit.assetId);
    if (asset && args.locationId && asset.locationId && asset.locationId !== args.locationId) {
      discrepancy = true;
    }
    if (args.condition && asset && args.canWriteAssets && asset.condition !== args.condition) {
      await ctx.db.patch(asset._id, { condition: args.condition, updatedAt: args.now });
      await writeAudit(ctx, {
        tenantId: args.tenantId,
        actorUserId: args.actorUserId,
        action: "catalog.asset_condition_observed",
        entityTable: "assets",
        entityId: asset._id,
        beforeJson: JSON.stringify({ condition: asset.condition }),
        afterJson: JSON.stringify({ condition: args.condition, source: "count" }),
      });
    }
  } else if (stock.length === 1 && assets.length === 0) {
    const hit = stock[0] as Extract<ScanHit, { kind: "stock" }>;
    kind = "stock";
    stockItemId = hit.stockItemId;
    if (!args.locationId) {
      note = note ?? "Stock count needs a location before the balance can change.";
    } else if (!args.canWriteInventory) {
      note = note ?? "Stock balance was left unchanged.";
    } else {
      const balance = await ctx.db
        .query("stockBalances")
        .withIndex("by_company_item_location", (q) =>
          q
            .eq("tenantId", args.tenantId)
            .eq("stockItemId", hit.stockItemId)
            .eq("locationId", args.locationId!),
        )
        .unique();
      expectedQuantity = balance?.quantity ?? 0;
      discrepancy = args.countedQuantity !== expectedQuantity;
      await applyStockMovement(ctx, {
        tenantId: args.tenantId,
        actorUserId: args.actorUserId,
        stockItemId: hit.stockItemId,
        movementType: "count",
        quantity: args.countedQuantity - expectedQuantity,
        toLocationId: args.locationId,
        idempotencyKey: args.clientLineKey,
        reason: "Physical count",
      });
    }
  } else if (hits.length === 0) {
    note = note ?? "No matching asset or stock item. Nothing was created.";
  } else {
    note = note ?? "That code matched more than one record, so nothing was changed.";
  }

  await ctx.db.insert("countLines", {
    tenantId: args.tenantId,
    sessionId: args.sessionId,
    clientLineKey: args.clientLineKey,
    scannedCode: args.scannedCode,
    kind,
    countedQuantity: args.countedQuantity,
    discrepancy,
    createdAt: args.now,
    ...(assetId ? { assetId } : {}),
    ...(stockItemId ? { stockItemId } : {}),
    ...(expectedQuantity !== undefined ? { expectedQuantity } : {}),
    ...(args.condition ? { condition: args.condition } : {}),
    ...(note ? { note } : {}),
  });
  return kind;
}

function requireKey(raw: string, label: string) {
  const key = raw.trim();
  if (!/^[A-Za-z0-9._:-]{1,80}$/.test(key)) {
    throw itamError("BAD_REQUEST", `${label} uses letters, numbers, and . _ : -.`);
  }
  return key;
}

function requireCount(quantity: number) {
  if (!Number.isSafeInteger(quantity) || quantity < 0 || quantity > 1_000_000) {
    throw itamError("BAD_REQUEST", "Counted quantity must be a whole number.");
  }
  return quantity;
}
