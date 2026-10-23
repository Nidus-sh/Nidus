import { LIST_CAP } from "@itam/shared";
import { v } from "convex/values";
import { internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import type { MutationCtx, QueryCtx } from "./_generated/server";
import { mutation, query } from "./_generated/server";
import { requireAnyPermission, requirePermission } from "./lib/access";
import { writeAudit } from "./lib/audit";
import { requireCompanyDoc } from "./lib/company";
import { itamError } from "./lib/errors";
import { assetCondition } from "./validators";

const ACK_TEXT_VERSION = "assignment-ack-v1";

export const myAssignments = query({
  args: {},
  handler: async (ctx) => {
    const access = await requireAnyPermission(ctx, ["assets.read", "acknowledgments.respond"]);
    const rows = await ctx.db
      .query("custodyAssignments")
      .withIndex("by_company_and_assignee", (q) =>
        q.eq("tenantId", access.company._id).eq("assigneeId", access.user._id),
      )
      .take(LIST_CAP);
    const assignments = [];
    for (const row of rows) {
      if (row.status !== "active") {
        continue;
      }
      const asset = await ctx.db.get(row.assetId);
      if (!asset || asset.tenantId !== access.company._id) {
        continue;
      }
      const ack = await pendingAck(ctx, access.company._id, row._id, access.user._id);
      assignments.push({
        assignmentId: row._id,
        assetId: asset._id,
        assetTag: asset.assetTag,
        name: asset.name,
        condition: asset.condition,
        acknowledgmentId: ack?._id ?? null,
        assignedAt: row.assignedAt,
      });
    }
    return { assignments };
  },
});

export const pendingAcknowledgments = query({
  args: {},
  handler: async (ctx) => {
    const access = await requirePermission(ctx, "acknowledgments.respond");
    const rows = await ctx.db
      .query("acknowledgments")
      .withIndex("by_company_user_status", (q) =>
        q.eq("tenantId", access.company._id).eq("userId", access.user._id).eq("status", "pending"),
      )
      .take(LIST_CAP);
    const acknowledgments = [];
    for (const row of rows) {
      const assignment = await ctx.db.get(row.custodyAssignmentId);
      if (!assignment || assignment.tenantId !== access.company._id || assignment.status !== "active") {
        continue;
      }
      const asset = await ctx.db.get(assignment.assetId);
      if (!asset || asset.tenantId !== access.company._id) {
        continue;
      }
      acknowledgments.push({
        acknowledgmentId: row._id,
        assignmentId: assignment._id,
        assetId: asset._id,
        assetTag: asset.assetTag,
        name: asset.name,
        requestedAt: row.requestedAt,
        textVersion: row.acknowledgmentTextVersion ?? ACK_TEXT_VERSION,
      });
    }
    return { acknowledgments };
  },
});

export const assignmentsForAsset = query({
  args: { assetId: v.id("assets") },
  handler: async (ctx, args) => {
    const access = await requirePermission(ctx, "assets.read");
    const asset = await requireCompanyDoc(
      await ctx.db.get(args.assetId),
      access.company._id,
      "Asset was not found.",
    );
    const rows = await ctx.db
      .query("custodyAssignments")
      .withIndex("by_company_asset_status", (q) =>
        q.eq("tenantId", access.company._id).eq("assetId", asset._id),
      )
      .take(20);
    const assignments = [];
    for (const row of rows) {
      const assignee = await ctx.db.get(row.assigneeId);
      assignments.push({
        id: row._id,
        status: row.status,
        assigneeId: row.assigneeId,
        assigneeName: assignee && assignee.tenantId === asset.tenantId ? assignee.displayName : "Unknown",
        assignedAt: row.assignedAt,
        returnedAt: row.returnedAt ?? null,
        suggestedFromIntune: row.suggestedFromIntune,
      });
    }
    return { assignments };
  },
});

export const assign = mutation({
  args: {
    assetId: v.id("assets"),
    assigneeId: v.id("users"),
    notes: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const access = await requirePermission(ctx, "assets.assign");
    const asset = await requireCompanyDoc(
      await ctx.db.get(args.assetId),
      access.company._id,
      "Asset was not found.",
    );
    if (asset.isArchived) {
      throw itamError("BAD_REQUEST", "Archived assets cannot be assigned.");
    }
    const active = await ctx.db
      .query("custodyAssignments")
      .withIndex("by_company_asset_status", (q) =>
        q.eq("tenantId", access.company._id).eq("assetId", asset._id).eq("status", "active"),
      )
      .take(1);
    if (active.length > 0 || asset.assigneeId) {
      throw itamError("BAD_REQUEST", "Return the asset before assigning it again.");
    }
    const assignee = await requireCompanyDoc(
      await ctx.db.get(args.assigneeId),
      access.company._id,
      "That person is not in this company.",
    );
    if (assignee.isArchived || assignee.lifecycle !== "active") {
      throw itamError("BAD_REQUEST", "That person cannot take custody.");
    }
    const now = Date.now();
    const assignmentId = await ctx.db.insert("custodyAssignments", {
      tenantId: access.company._id,
      assetId: asset._id,
      assigneeId: assignee._id,
      assignedByUserId: access.user._id,
      status: "active",
      assignedAt: now,
      suggestedFromIntune: false,
      ...(asset.locationId ? { locationId: asset.locationId } : {}),
      ...(args.notes?.trim() ? { notes: args.notes.trim().slice(0, 400) } : {}),
    });
    const acknowledgmentId = await ctx.db.insert("acknowledgments", {
      tenantId: access.company._id,
      custodyAssignmentId: assignmentId,
      userId: assignee._id,
      status: "pending",
      requestedAt: now,
      acknowledgmentTextVersion: ACK_TEXT_VERSION,
    });
    await ctx.db.patch(asset._id, {
      assigneeId: assignee._id,
      status: "assigned",
      updatedAt: now,
    });
    const notificationId = await ctx.db.insert("notifications", {
      tenantId: access.company._id,
      userId: assignee._id,
      channel: "in_app",
      severity: "info",
      title: "Confirm this assignment",
      body: `${asset.assetTag} ${asset.name} is waiting for your acknowledgment.`,
      href: `/asset/${asset._id}`,
      isRead: false,
      createdAt: now,
    });
    await ctx.scheduler.runAfter(0, internal.notificationsPush.dispatchPush, { notificationId });
    await writeAudit(ctx, {
      tenantId: access.company._id,
      actorUserId: access.user._id,
      action: "custody.assigned",
      entityTable: "assets",
      entityId: asset._id,
      beforeJson: JSON.stringify({ status: asset.status, assigneeId: null }),
      afterJson: JSON.stringify({
        status: "assigned",
        assigneeId: assignee._id,
        assignmentId,
        acknowledgmentId,
        suggestedFromIntune: false,
      }),
    });
    return { assignmentId, acknowledgmentId };
  },
});

export const returnToStock = mutation({
  args: {
    assetId: v.id("assets"),
    returnCondition: v.optional(assetCondition),
    locationId: v.optional(v.id("locations")),
    notes: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const access = await requirePermission(ctx, "assets.assign");
    const asset = await requireCompanyDoc(
      await ctx.db.get(args.assetId),
      access.company._id,
      "Asset was not found.",
    );
    const active = await ctx.db
      .query("custodyAssignments")
      .withIndex("by_company_asset_status", (q) =>
        q.eq("tenantId", access.company._id).eq("assetId", asset._id).eq("status", "active"),
      )
      .take(2);
    const assignment = active[0];
    if (!assignment) {
      throw itamError("BAD_REQUEST", "This asset has no active assignment.");
    }
    let locationId = asset.locationId;
    if (args.locationId) {
      const location = await requireCompanyDoc(
        await ctx.db.get(args.locationId),
        access.company._id,
        "Location was not found.",
      );
      if (location.isArchived) {
        throw itamError("BAD_REQUEST", "That location is archived.");
      }
      locationId = location._id;
    }
    const now = Date.now();
    await ctx.db.patch(assignment._id, {
      status: "returned",
      returnedAt: now,
      ...(args.returnCondition ? { returnCondition: args.returnCondition } : {}),
      ...(args.notes?.trim() ? { notes: args.notes.trim().slice(0, 400) } : {}),
      ...(locationId ? { locationId } : {}),
    });
    await expirePending(ctx, access.company._id, assignment._id);
    await ctx.db.patch(asset._id, {
      assigneeId: undefined,
      status: "in_stock",
      updatedAt: now,
      ...(args.returnCondition ? { condition: args.returnCondition } : {}),
      ...(locationId ? { locationId } : {}),
    });
    if (args.locationId && args.locationId !== asset.locationId) {
      await ctx.db.insert("assetTransfers", {
        tenantId: access.company._id,
        assetId: asset._id,
        toLocationId: args.locationId,
        actorUserId: access.user._id,
        createdAt: now,
        ...(asset.locationId ? { fromLocationId: asset.locationId } : {}),
        note: "Returned with the asset",
      });
    }
    await writeAudit(ctx, {
      tenantId: access.company._id,
      actorUserId: access.user._id,
      action: "custody.returned",
      entityTable: "assets",
      entityId: asset._id,
      beforeJson: JSON.stringify({ status: asset.status, assigneeId: asset.assigneeId ?? null }),
      afterJson: JSON.stringify({ status: "in_stock", assigneeId: null, assignmentId: assignment._id }),
    });
    return { assignmentId: assignment._id };
  },
});

export const signAcknowledgment = mutation({
  args: {
    acknowledgmentId: v.id("acknowledgments"),
    signerName: v.string(),
  },
  handler: async (ctx, args) => {
    const access = await requirePermission(ctx, "acknowledgments.respond");
    const ack = await ownPendingAck(ctx, access.company._id, access.user._id, args.acknowledgmentId);
    const signerName = args.signerName.trim();
    if (signerName.length < 2 || signerName.length > 80) {
      throw itamError("BAD_REQUEST", "Type the name you are acknowledging with.");
    }
    const now = Date.now();
    await ctx.db.patch(ack._id, {
      status: "signed",
      signedAt: now,
      signatureFormat: "typed_name_v1",
      signaturePayload: JSON.stringify({ signerName, signedAt: now }),
    });
    await writeAudit(ctx, {
      tenantId: access.company._id,
      actorUserId: access.user._id,
      action: "custody.acknowledgment_signed",
      entityTable: "acknowledgments",
      entityId: ack._id,
      afterJson: JSON.stringify({ signatureFormat: "typed_name_v1", signerName }),
    });
    return { acknowledgmentId: ack._id };
  },
});

export const declineAcknowledgment = mutation({
  args: { acknowledgmentId: v.id("acknowledgments") },
  handler: async (ctx, args) => {
    const access = await requirePermission(ctx, "acknowledgments.respond");
    const ack = await ownPendingAck(ctx, access.company._id, access.user._id, args.acknowledgmentId);
    const now = Date.now();
    await ctx.db.patch(ack._id, { status: "declined", signedAt: now });
    await writeAudit(ctx, {
      tenantId: access.company._id,
      actorUserId: access.user._id,
      action: "custody.acknowledgment_declined",
      entityTable: "acknowledgments",
      entityId: ack._id,
    });
    return { acknowledgmentId: ack._id };
  },
});

async function pendingAck(
  ctx: QueryCtx | MutationCtx,
  tenantId: Id<"tenants">,
  assignmentId: Id<"custodyAssignments">,
  userId: Id<"users">,
) {
  const rows = await ctx.db
    .query("acknowledgments")
    .withIndex("by_assignment", (q) => q.eq("custodyAssignmentId", assignmentId))
    .take(5);
  return (
    rows.find((row) => row.tenantId === tenantId && row.userId === userId && row.status === "pending") ??
    null
  );
}

async function ownPendingAck(
  ctx: MutationCtx,
  tenantId: Id<"tenants">,
  userId: Id<"users">,
  acknowledgmentId: Id<"acknowledgments">,
) {
  const ack = await requireCompanyDoc(
    await ctx.db.get(acknowledgmentId),
    tenantId,
    "Acknowledgment was not found.",
  );
  if (ack.userId !== userId) {
    throw itamError("NOT_FOUND", "Acknowledgment was not found.");
  }
  if (ack.status !== "pending") {
    throw itamError("BAD_REQUEST", "That acknowledgment is no longer pending.");
  }
  const assignment = await ctx.db.get(ack.custodyAssignmentId);
  if (!assignment || assignment.tenantId !== tenantId || assignment.status !== "active") {
    throw itamError("BAD_REQUEST", "That assignment is no longer active.");
  }
  return ack;
}

async function expirePending(ctx: MutationCtx, tenantId: Id<"tenants">, assignmentId: Id<"custodyAssignments">) {
  const rows = await ctx.db
    .query("acknowledgments")
    .withIndex("by_assignment", (q) => q.eq("custodyAssignmentId", assignmentId))
    .take(5);
  for (const row of rows) {
    if (row.tenantId === tenantId && row.status === "pending") {
      await ctx.db.patch(row._id, { status: "expired" });
    }
  }
}
