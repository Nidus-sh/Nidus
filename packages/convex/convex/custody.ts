import { ASSIGNMENT_ACK_TEXT_VERSION, LIST_CAP, PRODUCT_NAME, type EmailDeliveryStatus } from "@itam/shared";
import { v } from "convex/values";
import { internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import type { MutationCtx, QueryCtx } from "./_generated/server";
import { internalAction, internalMutation, internalQuery, mutation, query } from "./_generated/server";
import { requireAnyPermission, requirePermission } from "./lib/access";
import { loadTenets } from "./lib/tenets";
import { writeAudit } from "./lib/audit";
import { requireCompanyDoc } from "./lib/company";
import { itamError } from "./lib/errors";
import { readIntunePrimaryUser, samePrincipal } from "./lib/intunePrimaryUser";
import { buildSignature } from "./lib/signatureEvidence";
import { assetCondition, emailDeliveryStatus } from "./validators";

const DIRECTORY_MATCH_CAP = 500;
const DEFAULT_EMAIL_URL = "https://api.resend.com/emails";

type Reader = QueryCtx | MutationCtx;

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
      const ack = await latestAck(ctx, access.company._id, row._id);
      assignments.push({
        assignmentId: row._id,
        assetId: asset._id,
        assetTag: asset.assetTag,
        name: asset.name,
        condition: asset.condition,
        acknowledgmentId: ack?.status === "pending" ? ack._id : null,
        acknowledgmentStatus: ack?.status ?? null,
        handoffComplete: row.acknowledgedAt !== undefined,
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
        textVersion: row.acknowledgmentTextVersion ?? ASSIGNMENT_ACK_TEXT_VERSION,
        emailDelivery: row.emailDelivery ?? null,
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
      .take(LIST_CAP + 1);
    const capped = rows.length > LIST_CAP;
    const ordered = rows.slice(0, LIST_CAP).sort((left, right) => right.assignedAt - left.assignedAt);
    const assignments = [];
    for (const row of ordered) {
      assignments.push(await presentAssignment(ctx, access.company._id, row));
    }
    return { assignments, capped };
  },
});

/** Suggestion only. Matching a directory person does not write an assignment. */
export const intuneSuggestion = query({
  args: { assetId: v.id("assets") },
  handler: async (ctx, args) => {
    const access = await requirePermission(ctx, "assets.read");
    const asset = await requireCompanyDoc(
      await ctx.db.get(args.assetId),
      access.company._id,
      "Asset was not found.",
    );
    const suggestion = await findIntuneSuggestion(ctx, access.company._id, asset._id);
    if (!suggestion) {
      return { suggestion: null };
    }
    return {
      suggestion: {
        userPrincipalName: suggestion.userPrincipalName,
        userId: suggestion.user?._id ?? null,
        displayName: suggestion.user?.displayName ?? null,
        sourceAbsent: suggestion.sourceAbsent,
        matched: suggestion.user !== null,
      },
    };
  },
});

export const assign = mutation({
  args: {
    assetId: v.id("assets"),
    assigneeId: v.id("users"),
    notes: v.optional(v.string()),
    acceptIntuneSuggestion: v.optional(v.boolean()),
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
    const suggestion = await findIntuneSuggestion(ctx, access.company._id, asset._id);
    let suggestedFromIntune = false;
    if (args.acceptIntuneSuggestion) {
      if (!suggestion?.user || suggestion.user._id !== assignee._id) {
        throw itamError(
          "BAD_REQUEST",
          "Intune did not suggest that person. Confirm the primary user, or assign someone else without the Intune flag.",
        );
      }
      suggestedFromIntune = true;
    }
    const now = Date.now();
    const tenets = await loadTenets(ctx, access.company._id);
    const acknowledgmentRequired = tenets.custody.acknowledgmentRequired;
    const emailDelivery: EmailDeliveryStatus = assignee.email?.includes("@") ? "queued" : "no_address";
    const assignmentId = await ctx.db.insert("custodyAssignments", {
      tenantId: access.company._id,
      assetId: asset._id,
      assigneeId: assignee._id,
      assignedByUserId: access.user._id,
      status: "active",
      assignedAt: now,
      suggestedFromIntune,
      ...(acknowledgmentRequired ? {} : { acknowledgedAt: now }),
      ...(asset.locationId ? { locationId: asset.locationId } : {}),
      ...(args.notes?.trim() ? { notes: args.notes.trim().slice(0, 400) } : {}),
    });
    const acknowledgmentId = await ctx.db.insert("acknowledgments", {
      tenantId: access.company._id,
      custodyAssignmentId: assignmentId,
      userId: assignee._id,
      status: acknowledgmentRequired ? "pending" : "signed",
      requestedAt: now,
      ...(acknowledgmentRequired ? {} : { signedAt: now }),
      acknowledgmentTextVersion: ASSIGNMENT_ACK_TEXT_VERSION,
      emailDelivery: acknowledgmentRequired ? emailDelivery : "not_configured",
    });
    await ctx.db.patch(asset._id, {
      assigneeId: assignee._id,
      status: "assigned",
      updatedAt: now,
    });
    const storedDelivery = acknowledgmentRequired ? emailDelivery : ("not_configured" as const);
    const notificationId = await ctx.db.insert("notifications", {
      tenantId: access.company._id,
      userId: assignee._id,
      channel: "in_app",
      severity: "info",
      title: acknowledgmentRequired ? "Confirm this assignment" : "Assignment recorded",
      body: acknowledgmentRequired
        ? `${asset.assetTag} ${asset.name} is waiting for your acknowledgment.`
        : `${asset.assetTag} ${asset.name} was assigned without a signature because acknowledgment is not required.`,
      href: `/asset/${asset._id}`,
      isRead: false,
      createdAt: now,
    });
    await ctx.scheduler.runAfter(0, internal.notificationsPush.dispatchPush, { notificationId });
    if (acknowledgmentRequired && emailDelivery === "queued") {
      await ctx.scheduler.runAfter(0, internal.custody.dispatchAcknowledgmentEmail, { acknowledgmentId });
    }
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
        suggestedFromIntune,
        handoffComplete: !acknowledgmentRequired,
        emailDelivery: storedDelivery,
      }),
    });
    return {
      assignmentId,
      acknowledgmentId,
      handoffComplete: !acknowledgmentRequired,
      emailDelivery: storedDelivery,
    };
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
      beforeJson: JSON.stringify({
        status: asset.status,
        assigneeId: asset.assigneeId ?? null,
        isArchived: asset.isArchived,
      }),
      afterJson: JSON.stringify({
        status: "in_stock",
        assigneeId: null,
        assignmentId: assignment._id,
        isArchived: asset.isArchived,
        preserved: true,
      }),
    });
    return { assignmentId: assignment._id };
  },
});

export const signAcknowledgment = mutation({
  args: {
    acknowledgmentId: v.id("acknowledgments"),
    signerName: v.string(),
    strokesJson: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const access = await requirePermission(ctx, "acknowledgments.respond");
    const ack = await ownPendingAck(ctx, access.company._id, access.user._id, args.acknowledgmentId);
    const now = Date.now();
    const signature = buildSignature(args.signerName, args.strokesJson, now);
    await ctx.db.patch(ack._id, {
      status: "signed",
      signedAt: now,
      signatureFormat: signature.format,
      signaturePayload: signature.payload,
    });
    await ctx.db.patch(ack.custodyAssignmentId, { acknowledgedAt: now });
    await writeAudit(ctx, {
      tenantId: access.company._id,
      actorUserId: access.user._id,
      action: "custody.acknowledgment_signed",
      entityTable: "acknowledgments",
      entityId: ack._id,
      beforeJson: JSON.stringify({ status: "pending", handoffComplete: false }),
      afterJson: JSON.stringify({
        status: "signed",
        signatureFormat: signature.format,
        signerName: signature.signerName,
        signedAt: now,
        handoffComplete: true,
      }),
    });
    return { acknowledgmentId: ack._id, handoffComplete: true as const, signedAt: now };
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
      afterJson: JSON.stringify({ handoffComplete: false }),
    });
    return { acknowledgmentId: ack._id, handoffComplete: false as const };
  },
});

export const emailTarget = internalQuery({
  args: { acknowledgmentId: v.id("acknowledgments") },
  handler: async (ctx, args) => {
    const ack = await ctx.db.get(args.acknowledgmentId);
    if (!ack || ack.emailDelivery !== "queued" || ack.status !== "pending") {
      return null;
    }
    const user = await ctx.db.get(ack.userId);
    const assignment = await ctx.db.get(ack.custodyAssignmentId);
    if (!user || !assignment || user.tenantId !== ack.tenantId || assignment.tenantId !== ack.tenantId) {
      return null;
    }
    const asset = await ctx.db.get(assignment.assetId);
    const company = await ctx.db.get(ack.tenantId);
    if (!asset || asset.tenantId !== ack.tenantId || !company || !user.email) {
      return null;
    }
    return {
      email: user.email,
      assetTag: asset.assetTag,
      assetName: asset.name,
      companyName: company.brandName || company.name,
    };
  },
});

export const recordEmailDelivery = internalMutation({
  args: {
    acknowledgmentId: v.id("acknowledgments"),
    emailDelivery: emailDeliveryStatus,
    emailMessageId: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const ack = await ctx.db.get(args.acknowledgmentId);
    if (!ack || ack.emailDelivery !== "queued") {
      return { updated: false as const };
    }
    if (args.emailDelivery === "queued" || args.emailDelivery === "no_address") {
      return { updated: false as const };
    }
    if (args.emailDelivery === "sent") {
      const emailMessageId = args.emailMessageId?.trim() ?? "";
      if (!emailMessageId) {
        throw itamError("BAD_REQUEST", "A sent acknowledgment email needs the provider message id.");
      }
      await ctx.db.patch(ack._id, { emailDelivery: "sent", emailMessageId });
      return { updated: true as const };
    }
    await ctx.db.patch(ack._id, { emailDelivery: args.emailDelivery });
    return { updated: true as const };
  },
});

/**
 * Sends only when ITAM_EMAIL_API_KEY and ITAM_EMAIL_FROM are set.
 * Missing credentials stay `not_configured` and never write emailMessageId.
 */
export const dispatchAcknowledgmentEmail = internalAction({
  args: { acknowledgmentId: v.id("acknowledgments") },
  handler: async (ctx, args) => {
    const apiKey = process.env.ITAM_EMAIL_API_KEY?.trim() ?? "";
    const from = process.env.ITAM_EMAIL_FROM?.trim() ?? "";
    const url = (process.env.ITAM_EMAIL_API_URL?.trim() || DEFAULT_EMAIL_URL).trim();
    const configured = apiKey.length > 0 && from.includes("@") && url.startsWith("https://");
    if (!configured) {
      await ctx.runMutation(internal.custody.recordEmailDelivery, {
        acknowledgmentId: args.acknowledgmentId,
        emailDelivery: "not_configured",
      });
      return { sent: false as const, reason: "not_configured" as const };
    }
    const target = await ctx.runQuery(internal.custody.emailTarget, {
      acknowledgmentId: args.acknowledgmentId,
    });
    if (!target) {
      await ctx.runMutation(internal.custody.recordEmailDelivery, {
        acknowledgmentId: args.acknowledgmentId,
        emailDelivery: "skipped",
      });
      return { sent: false as const, reason: "skipped" as const };
    }
    try {
      const response = await fetch(url, {
        method: "POST",
        headers: {
          authorization: `Bearer ${apiKey}`,
          "content-type": "application/json",
        },
        body: JSON.stringify({
          from,
          to: [target.email],
          subject: `Acknowledge ${target.assetTag}`,
          text: `${target.companyName} assigned ${target.assetTag} ${target.assetName} to you. Sign in to ${PRODUCT_NAME} and acknowledge it. This email does not complete the handoff.`,
        }),
      });
      const raw = await response.text();
      if (!response.ok) {
        await ctx.runMutation(internal.custody.recordEmailDelivery, {
          acknowledgmentId: args.acknowledgmentId,
          emailDelivery: "failed",
        });
        return { sent: false as const, reason: "failed" as const };
      }
      let messageId = "";
      try {
        const parsed = JSON.parse(raw) as { id?: unknown };
        if (typeof parsed.id === "string") {
          messageId = parsed.id.trim();
        }
      } catch {
        messageId = "";
      }
      if (!messageId) {
        await ctx.runMutation(internal.custody.recordEmailDelivery, {
          acknowledgmentId: args.acknowledgmentId,
          emailDelivery: "failed",
        });
        return { sent: false as const, reason: "failed" as const };
      }
      await ctx.runMutation(internal.custody.recordEmailDelivery, {
        acknowledgmentId: args.acknowledgmentId,
        emailDelivery: "sent",
        emailMessageId: messageId,
      });
      return { sent: true as const, reason: "sent" as const };
    } catch {
      await ctx.runMutation(internal.custody.recordEmailDelivery, {
        acknowledgmentId: args.acknowledgmentId,
        emailDelivery: "failed",
      });
      return { sent: false as const, reason: "failed" as const };
    }
  },
});

async function presentAssignment(ctx: Reader, tenantId: Id<"tenants">, row: Doc<"custodyAssignments">) {
  const assignee = await ctx.db.get(row.assigneeId);
  const ack = await latestAck(ctx, tenantId, row._id);
  return {
    id: row._id,
    status: row.status,
    assigneeId: row.assigneeId,
    assigneeName: assignee && assignee.tenantId === tenantId ? assignee.displayName : "Unknown",
    assignedAt: row.assignedAt,
    returnedAt: row.returnedAt ?? null,
    returnCondition: row.returnCondition ?? null,
    suggestedFromIntune: row.suggestedFromIntune,
    notes: row.notes ?? null,
    acknowledgmentId: ack?._id ?? null,
    acknowledgmentStatus: ack?.status ?? null,
    acknowledgedAt: row.acknowledgedAt ?? null,
    handoffComplete: row.acknowledgedAt !== undefined,
    returnRequestedAt: row.returnRequestedAt ?? null,
    emailDelivery: ack?.emailDelivery ?? null,
    signedAt: ack?.signedAt ?? null,
    signerName: signerNameFrom(ack?.signaturePayload),
    signatureFormat: ack?.signatureFormat ?? null,
  };
}

function signerNameFrom(payload: string | undefined) {
  if (!payload) {
    return null;
  }
  try {
    const parsed = JSON.parse(payload) as { signerName?: unknown };
    return typeof parsed.signerName === "string" ? parsed.signerName : null;
  } catch {
    return null;
  }
}

async function latestAck(ctx: Reader, tenantId: Id<"tenants">, assignmentId: Id<"custodyAssignments">) {
  const rows = await ctx.db
    .query("acknowledgments")
    .withIndex("by_assignment", (q) => q.eq("custodyAssignmentId", assignmentId))
    .take(5);
  return rows.find((row) => row.tenantId === tenantId) ?? null;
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

async function findIntuneSuggestion(ctx: Reader, tenantId: Id<"tenants">, assetId: Id<"assets">) {
  const records = await ctx.db
    .query("assetSourceRecords")
    .withIndex("by_asset", (q) => q.eq("assetId", assetId))
    .take(20);
  const intune = records
    .filter((record) => record.tenantId === tenantId && record.source === "intune")
    .sort((left, right) => right.lastSeenAt - left.lastSeenAt);
  for (const record of intune) {
    const userPrincipalName = readIntunePrimaryUser(record.payloadJson);
    if (!userPrincipalName) {
      continue;
    }
    const people = await ctx.db
      .query("users")
      .withIndex("by_tenant", (q) => q.eq("tenantId", tenantId))
      .take(DIRECTORY_MATCH_CAP);
    const user =
      people.find(
        (person) =>
          !person.isArchived &&
          (samePrincipal(person.userPrincipalName, userPrincipalName) ||
            samePrincipal(person.email, userPrincipalName)),
      ) ?? null;
    return {
      userPrincipalName,
      user,
      sourceAbsent: record.absentSince !== undefined,
    };
  }
  return null;
}

/**
 * Default tenet: Intune primary user is a suggestion and this writes nothing.
 * When the tenet is off, an unassigned linked asset is assigned to the matched person.
 */
export async function applyIntuneSuggestionsIfEnabled(ctx: MutationCtx, tenantId: Id<"tenants">) {
  const tenets = await loadTenets(ctx, tenantId);
  if (tenets.custody.intunePrimaryUserSuggestionOnly) {
    return { assigned: 0 };
  }
  const records = await ctx.db
    .query("assetSourceRecords")
    .withIndex("by_company_source_external", (q) => q.eq("tenantId", tenantId).eq("source", "intune"))
    .take(30);
  let assigned = 0;
  for (const record of records) {
    if (!record.assetId || record.tenantId !== tenantId) {
      continue;
    }
    const asset = await ctx.db.get(record.assetId);
    if (!asset || asset.tenantId !== tenantId || asset.isArchived || asset.assigneeId) {
      continue;
    }
    const suggestion = await findIntuneSuggestion(ctx, tenantId, asset._id);
    if (!suggestion?.user || suggestion.user.lifecycle !== "active") {
      continue;
    }
    const now = Date.now();
    const acknowledgmentRequired = tenets.custody.acknowledgmentRequired;
    const assignmentId = await ctx.db.insert("custodyAssignments", {
      tenantId,
      assetId: asset._id,
      assigneeId: suggestion.user._id,
      assignedByUserId: suggestion.user._id,
      status: "active",
      assignedAt: now,
      suggestedFromIntune: true,
      notes: "Applied from the Intune primary user because suggestion-only is off.",
      ...(acknowledgmentRequired ? {} : { acknowledgedAt: now }),
      ...(asset.locationId ? { locationId: asset.locationId } : {}),
    });
    await ctx.db.insert("acknowledgments", {
      tenantId,
      custodyAssignmentId: assignmentId,
      userId: suggestion.user._id,
      status: acknowledgmentRequired ? "pending" : "signed",
      requestedAt: now,
      ...(acknowledgmentRequired ? {} : { signedAt: now }),
      acknowledgmentTextVersion: ASSIGNMENT_ACK_TEXT_VERSION,
      emailDelivery: "not_configured",
    });
    await ctx.db.patch(asset._id, { assigneeId: suggestion.user._id, status: "assigned", updatedAt: now });
    await writeAudit(ctx, {
      tenantId,
      action: "custody.intune_auto_assigned",
      entityTable: "assets",
      entityId: asset._id,
      afterJson: JSON.stringify({ assigneeId: suggestion.user._id, suggestedFromIntune: true }),
    });
    assigned += 1;
  }
  return { assigned };
}
