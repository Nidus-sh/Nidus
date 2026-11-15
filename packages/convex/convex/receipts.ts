import { RECEIPT_LINK_TTL_MS, RECEIPT_MAX_LINES, receiptReference, type ReceiptLine, type ReceiptSignedVia } from "@itam/shared";
import { v } from "convex/values";
import { internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import type { MutationCtx, QueryCtx } from "./_generated/server";
import { internalAction, internalMutation, mutation, query } from "./_generated/server";
import { requireActor, requirePermission } from "./lib/access";
import { writeAudit } from "./lib/audit";
import { requireCompanyDoc } from "./lib/company";
import { companyEmailBrand } from "./lib/email/brand";
import { sendEmail } from "./lib/email/send";
import { receiptEmail } from "./lib/email/templates";
import { hashEmailToken, newEmailToken, plausibleToken } from "./lib/email/tokens";
import { itamError } from "./lib/errors";
import { inScope, requireAnyScoped, requireScoped } from "./lib/locationScope";
import {
  buildLines,
  changedLines,
  completeHandoffs,
  insertReceipt,
  lineKey,
  readLines,
  receiptSignatureHash,
  recipientReceipts,
  resolveRecipient,
  signerKey,
  verifyReceipt,
} from "./lib/receipts";
import { buildSignature } from "./lib/signatureEvidence";
import { publicCompanyUrl, signupPolicy } from "./lib/tenets";
import { assertModuleOn } from "./lib/features";
import { assignAsset } from "./custody";
import { applyStockMovement } from "./stock";
import { receiptStatus } from "./validators";

/**
 * Staff receipts (#74). IT requests one for a person's assets and issued
 * stock. The person signs either signed in to Nidus or from the link emailed
 * to them, with no sign-in. See DECISIONS.md "Staff receipts".
 */

type Reader = QueryCtx | MutationCtx;

const MANAGE_PERMISSIONS = ["assets.assign", "inventory.write"] as const;
const LIST_LIMIT = 100;
/** Assignment reads spent on "items changed" flags in one list. */
const CHANGE_CHECK_BUDGET = 300;

function canManage(permissions: readonly string[]) {
  return MANAGE_PERMISSIONS.some((permission) => permissions.includes(permission));
}

async function nameOf(ctx: Reader, tenantId: Id<"tenants">, userId: Id<"users"> | undefined) {
  if (!userId) return null;
  const user = await ctx.db.get(userId);
  return user && user.tenantId === tenantId ? user.displayName : null;
}

function signatureView(payload: string | undefined) {
  if (!payload) return null;
  try {
    const parsed = JSON.parse(payload) as { signerName?: unknown; strokes?: unknown };
    return {
      signerName: typeof parsed.signerName === "string" ? parsed.signerName : null,
      strokes: Array.isArray(parsed.strokes) ? (parsed.strokes as Array<{ points: Array<{ x: number; y: number }> }>) : null,
    };
  } catch {
    return null;
  }
}

function summary(row: Doc<"staffReceipts">) {
  return {
    id: row._id,
    reference: receiptReference(row.contentHash),
    status: row.status,
    recipientUserId: row.recipientUserId ?? null,
    recipientPersonId: row.recipientPersonId ?? null,
    recipientName: row.recipientName,
    lineCount: row.lineCount,
    requestedAt: row.requestedAt,
    signedAt: row.signedAt ?? null,
    declinedAt: row.declinedAt ?? null,
    revokedAt: row.revokedAt ?? null,
    supersededByReceiptId: row.supersededByReceiptId ?? null,
  };
}

/** Changed-item flags for open and signed receipts, within a read budget. */
async function withChangeFlags(ctx: Reader, rows: Doc<"staffReceipts">[]) {
  let budget = CHANGE_CHECK_BUDGET;
  const result = [];
  for (const row of rows) {
    const assetLines = readLines(row).filter((line) => line.kind === "asset").length;
    let itemsChanged: boolean | null = null;
    if ((row.status === "pending" || row.status === "signed") && assetLines <= budget) {
      budget -= assetLines;
      itemsChanged = (await changedLines(ctx, row)).length > 0;
    } else if (row.status !== "pending" && row.status !== "signed") {
      itemsChanged = false;
    }
    result.push({ ...summary(row), itemsChanged });
  }
  return result;
}

const recipientArgs = {
  userId: v.optional(v.id("users")),
  personId: v.optional(v.id("directoryPeople")),
};

// --- Lists -------------------------------------------------------------------

/** The signed-in person's own receipts, newest first. */
export const listMine = query({
  args: {},
  handler: async (ctx) => {
    const access = await requirePermission(ctx, "acknowledgments.respond");
    const rows = await ctx.db
      .query("staffReceipts")
      .withIndex("by_company_recipient_requested", (q) =>
        q.eq("tenantId", access.company._id).eq("recipientUserId", access.user._id),
      )
      .order("desc")
      .take(LIST_LIMIT);
    // Assets on a pending receipt: signing the receipt completes their acknowledgment too.
    const pendingAssignmentIds = rows
      .filter((row) => row.status === "pending")
      .flatMap((row) => readLines(row).flatMap((line) => (line.kind === "asset" ? [line.custodyAssignmentId] : [])));
    return { receipts: rows.map(summary), pendingAssignmentIds };
  },
});

/** Every receipt in the company, for people who read custody history. */
export const list = query({
  args: { status: v.optional(receiptStatus) },
  handler: async (ctx, args) => {
    const access = await requirePermission(ctx, "people.read");
    await assertModuleOn(ctx, access.company._id, "receipts");
    const status = args.status;
    const rows = status
      ? await ctx.db
          .query("staffReceipts")
          .withIndex("by_company_status_requested", (q) =>
            q.eq("tenantId", access.company._id).eq("status", status),
          )
          .order("desc")
          .take(LIST_LIMIT)
      : await ctx.db
          .query("staffReceipts")
          .withIndex("by_company_and_requested", (q) => q.eq("tenantId", access.company._id))
          .order("desc")
          .take(LIST_LIMIT);
    return { receipts: await withChangeFlags(ctx, rows), capped: rows.length >= LIST_LIMIT };
  },
});

/** One person's receipts (by account or by directory entry), for their profile page. */
export const forPerson = query({
  args: recipientArgs,
  handler: async (ctx, args) => {
    const access = await requirePermission(ctx, "people.read");
    await assertModuleOn(ctx, access.company._id, "receipts");
    const found = new Map<Id<"staffReceipts">, Doc<"staffReceipts">>();
    let personId = args.personId;
    if (args.userId) {
      const userId = args.userId;
      const rows = await ctx.db
        .query("staffReceipts")
        .withIndex("by_company_recipient_requested", (q) => q.eq("tenantId", access.company._id).eq("recipientUserId", userId))
        .order("desc")
        .take(LIST_LIMIT);
      for (const row of rows) found.set(row._id, row);
    }
    if (personId) {
      const person = await ctx.db.get(personId);
      if (!person || person.tenantId !== access.company._id) personId = undefined;
    }
    if (personId) {
      const id = personId;
      const rows = await ctx.db
        .query("staffReceipts")
        .withIndex("by_company_person_requested", (q) => q.eq("tenantId", access.company._id).eq("recipientPersonId", id))
        .order("desc")
        .take(LIST_LIMIT);
      for (const row of rows) found.set(row._id, row);
    }
    const rows = [...found.values()].sort((left, right) => right.requestedAt - left.requestedAt).slice(0, LIST_LIMIT);
    return { receipts: await withChangeFlags(ctx, rows) };
  },
});

// --- One receipt (signed in) ---------------------------------------------------

/**
 * Open to the recipient and to anyone with `people.read`. Everyone else gets
 * "not found", including other staff.
 */
export const get = query({
  args: { receiptId: v.id("staffReceipts") },
  handler: async (ctx, args) => {
    const access = await requireActor(ctx);
    await assertModuleOn(ctx, access.company._id, "receipts");
    const row = await ctx.db.get(args.receiptId);
    const isRecipient = Boolean(row?.recipientUserId && row.recipientUserId === access.user._id);
    if (!row || row.tenantId !== access.company._id || !(isRecipient || access.permissions.includes("people.read"))) {
      return null;
    }
    const lines = readLines(row);
    const changes = row.status === "pending" || row.status === "signed" ? await changedLines(ctx, row) : [];
    const verification = await verifyReceipt(row);
    const signature = signatureView(row.signaturePayload);
    const isAdmin = access.permissions.includes("admin.access");
    // Admins can manage any receipt, including their own; others cannot change their own.
    const manager = isAdmin || (canManage(access.permissions) && !isRecipient);
    return {
      ...summary(row),
      recipientEmail: row.recipientEmail ?? null,
      lines,
      note: row.note ?? null,
      textVersion: row.textVersion,
      requestedByName: await nameOf(ctx, row.tenantId, row.requestedByUserId),
      revokedByName: await nameOf(ctx, row.tenantId, row.revokedByUserId),
      revokeReason: row.revokeReason ?? null,
      declineReason: row.declineReason ?? null,
      supersedesReceiptId: row.supersedesReceiptId ?? null,
      contentHash: row.contentHash,
      signatureHash: row.signatureHash ?? null,
      signatureFormat: row.signatureFormat ?? null,
      signedVia: row.signedVia ?? null,
      signedEmail: row.signedEmail ?? null,
      signerName: signature?.signerName ?? null,
      signatureStrokes: signature?.strokes ?? null,
      email: {
        to: row.emailedTo ?? null,
        delivery: row.emailDelivery ?? null,
        sentAt: row.emailedAt ?? null,
        linkExpiresAt: row.linkExpiresAt ?? null,
      },
      verification,
      changes,
      viewerIsRecipient: isRecipient,
      canSign: isRecipient && row.status === "pending" && changes.length === 0 && verification.content,
      canManage: manager,
      canResendEmail: manager && row.status === "pending" && Boolean(row.emailedTo),
      canDelete: isAdmin,
    };
  },
});

/** What IT can put on a receipt for this person: assets they hold and stock issued to them. */
export const candidates = query({
  args: recipientArgs,
  handler: async (ctx, args) => {
    const access = await requireAnyScoped(ctx, [...MANAGE_PERMISSIONS]);
    await assertModuleOn(ctx, access.company._id, "receipts");
    let recipient;
    try {
      recipient = await resolveRecipient(ctx, access.company._id, args);
    } catch (error) {
      return { recipientName: null, reachable: false, reason: (error as Error).message, emailTo: null, canSignIn: false, assets: [], stock: [] };
    }
    const onReceipt = await linesOnOpenReceipts(ctx, access.company._id, recipient);
    const assignments = new Map<Id<"custodyAssignments">, Doc<"custodyAssignments">>();
    if (access.permissions.includes("assets.assign")) {
      if (recipient.userId) {
        const userId = recipient.userId;
        for (const row of await ctx.db
          .query("custodyAssignments")
          .withIndex("by_company_and_assignee", (q) => q.eq("tenantId", access.company._id).eq("assigneeId", userId))
          .take(200)) {
          assignments.set(row._id, row);
        }
      }
      if (recipient.personId) {
        const personId = recipient.personId;
        for (const row of await ctx.db
          .query("custodyAssignments")
          .withIndex("by_company_and_assignee_person", (q) => q.eq("tenantId", access.company._id).eq("assigneePersonId", personId))
          .take(200)) {
          assignments.set(row._id, row);
        }
      }
    }
    const assets = [];
    for (const row of assignments.values()) {
      if (row.status !== "active") continue;
      const asset = await ctx.db.get(row.assetId);
      if (!asset || asset.tenantId !== access.company._id || !inScope(access.scope, asset.locationId)) continue;
      assets.push({
        assignmentId: row._id,
        assetId: asset._id,
        assetTag: asset.assetTag,
        name: asset.name,
        assignedAt: row.assignedAt,
        onReceipt: onReceipt.get(`a:${row._id}`) ?? null,
      });
    }
    const movements = new Map<Id<"stockMovements">, Doc<"stockMovements">>();
    if (access.permissions.includes("inventory.write")) {
      if (recipient.userId) {
        const userId = recipient.userId;
        for (const row of await ctx.db
          .query("stockMovements")
          .withIndex("by_company_and_recipient_user", (q) => q.eq("tenantId", access.company._id).eq("recipientUserId", userId))
          .order("desc")
          .take(50)) {
          movements.set(row._id, row);
        }
      }
      if (recipient.personId) {
        const personId = recipient.personId;
        for (const row of await ctx.db
          .query("stockMovements")
          .withIndex("by_company_and_recipient_person", (q) => q.eq("tenantId", access.company._id).eq("recipientPersonId", personId))
          .order("desc")
          .take(50)) {
          movements.set(row._id, row);
        }
      }
    }
    const stock = [];
    for (const row of [...movements.values()].sort((left, right) => right.createdAt - left.createdAt)) {
      if (row.movementType !== "issue" || !inScope(access.scope, row.fromLocationId)) continue;
      const item = await ctx.db.get(row.stockItemId);
      if (!item || item.tenantId !== access.company._id) continue;
      stock.push({
        movementId: row._id,
        stockItemId: item._id,
        sku: item.sku,
        name: item.name,
        unit: item.unit,
        quantity: Math.abs(row.quantity),
        issuedAt: row.createdAt,
        onReceipt: onReceipt.get(`s:${row._id}`) ?? null,
      });
    }
    return {
      recipientName: recipient.name,
      reachable: true,
      reason: null,
      emailTo: recipient.email,
      canSignIn: recipient.canSignIn,
      assets,
      stock,
    };
  },
});

/** Items already on a pending or signed receipt for this person, keyed like `lineKey`. */
async function linesOnOpenReceipts(
  ctx: Reader,
  tenantId: Id<"tenants">,
  recipient: { userId?: Id<"users">; personId?: Id<"directoryPeople"> },
) {
  const found = new Map<string, { receiptId: Id<"staffReceipts">; reference: string; status: "pending" | "signed" }>();
  for (const status of ["pending", "signed"] as const) {
    for (const row of await recipientReceipts(ctx, tenantId, recipient, status)) {
      for (const line of readLines(row)) {
        found.set(lineKey(line), { receiptId: row._id, reference: receiptReference(row.contentHash), status });
      }
    }
  }
  return found;
}

// --- Request -----------------------------------------------------------------

export const request = mutation({
  args: {
    ...recipientArgs,
    assignmentIds: v.array(v.id("custodyAssignments")),
    stockMovementIds: v.array(v.id("stockMovements")),
    note: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const access = await requireAnyScoped(ctx, [...MANAGE_PERMISSIONS]);
    await assertModuleOn(ctx, access.company._id, "receipts");
    const recipient = await resolveRecipient(ctx, access.company._id, { userId: args.userId, personId: args.personId });
    const lines = await buildLines(
      ctx,
      access.company._id,
      recipient,
      { assignmentIds: args.assignmentIds, stockMovementIds: args.stockMovementIds },
      access,
    );
    return await insertReceipt(ctx, {
      tenantId: access.company._id,
      actorUserId: access.user._id,
      recipient,
      lines,
      note: args.note,
    });
  },
});

// --- Checkout (cart) -------------------------------------------------------------

/**
 * Hand a person a cart in one step: assign the assets, issue the stock, and ask
 * them to sign one receipt for all of it. One mutation, so either everything
 * happens or nothing does (Convex rolls back the whole write on any error).
 */
export const checkout = mutation({
  args: {
    ...recipientArgs,
    /** Assets that nobody holds now. Each is assigned to the recipient. */
    assetIds: v.array(v.id("assets")),
    /** Stock to issue, one line per item and the location it comes from. */
    stock: v.array(
      v.object({
        stockItemId: v.id("stockItems"),
        fromLocationId: v.id("locations"),
        quantity: v.number(),
      }),
    ),
    note: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const cartAccess = await requireAnyScoped(ctx, [...MANAGE_PERMISSIONS]);
    const tenantId = cartAccess.company._id;
    await assertModuleOn(ctx, tenantId, "receipts");
    const lineTotal = args.assetIds.length + args.stock.length;
    if (lineTotal === 0) {
      throw itamError("BAD_REQUEST", "Add at least one asset or stock item to the cart.");
    }
    if (lineTotal > RECEIPT_MAX_LINES) {
      throw itamError("BAD_REQUEST", `A receipt can list at most ${RECEIPT_MAX_LINES} items.`);
    }
    if (new Set(args.assetIds).size !== args.assetIds.length) {
      throw itamError("BAD_REQUEST", "The same asset is in the cart twice.");
    }
    const recipient = await resolveRecipient(ctx, tenantId, { userId: args.userId, personId: args.personId });

    const assignmentIds: Id<"custodyAssignments">[] = [];
    if (args.assetIds.length > 0) {
      const assetAccess = await requireScoped(ctx, "assets.assign");
      for (const assetId of args.assetIds) {
        const assigned = await assignAsset(
          ctx,
          assetAccess,
          { assetId, ...(recipient.userId ? { assigneeId: recipient.userId } : { assigneePersonId: recipient.personId }) },
          { inCart: true, requestReceipt: false },
        );
        assignmentIds.push(assigned.assignmentId);
      }
    }

    const stockMovementIds: Id<"stockMovements">[] = [];
    if (args.stock.length > 0) {
      const stockAccess = await requireScoped(ctx, "inventory.write");
      for (const line of args.stock) {
        const issued = await applyStockMovement(ctx, {
          tenantId,
          actorUserId: cartAccess.user._id,
          stockItemId: line.stockItemId,
          movementType: "issue",
          quantity: line.quantity,
          fromLocationId: line.fromLocationId,
          ...(recipient.userId ? { recipientUserId: recipient.userId } : { recipientPersonId: recipient.personId }),
          scope: stockAccess.scope,
        });
        stockMovementIds.push(issued.movementId);
      }
    }

    const lines = await buildLines(ctx, tenantId, recipient, { assignmentIds, stockMovementIds }, cartAccess);
    const receipt = await insertReceipt(ctx, {
      tenantId,
      actorUserId: cartAccess.user._id,
      recipient,
      lines,
      note: args.note,
    });
    return { ...receipt, assignmentIds, stockMovementIds };
  },
});

// --- Sign and decline ------------------------------------------------------------

const signArgs = {
  signerName: v.string(),
  strokesJson: v.optional(v.string()),
  /** The explicit "I received these items" box. */
  confirmed: v.literal(true),
};

/** Shared by the signed-in and emailed-link paths once the signer is established. */
async function applySignature(
  ctx: MutationCtx,
  row: Doc<"staffReceipts">,
  input: {
    via: ReceiptSignedVia;
    signerName: string;
    strokesJson?: string;
    actorUserId?: Id<"users">;
  },
) {
  if (!(await verifyReceipt(row)).content) {
    throw itamError("BAD_REQUEST", "This receipt failed its integrity check. Ask IT to reissue it.");
  }
  if ((await changedLines(ctx, row)).length > 0) {
    throw itamError("BAD_REQUEST", "Some items on this receipt changed. Ask IT to reissue it.");
  }
  const now = Date.now();
  const signature = buildSignature(input.signerName, input.strokesJson, now, row.textVersion);
  const signedEmail = input.via === "email_link" ? row.emailedTo : undefined;
  const signatureHash = await receiptSignatureHash({
    contentHash: row.contentHash,
    signer: signerKey(input.via, { userId: row.recipientUserId, email: signedEmail }),
    signedAt: now,
    signatureFormat: signature.format,
    signaturePayload: signature.payload,
  });
  await ctx.db.patch(row._id, {
    status: "signed",
    signedAt: now,
    signedVia: input.via,
    ...(signedEmail ? { signedEmail } : {}),
    signatureFormat: signature.format,
    signaturePayload: signature.payload,
    signatureHash,
  });
  const handoffs = await completeHandoffs(ctx, row, signature, now, input.actorUserId);
  await notifyRequester(ctx, row, "Receipt signed", `${row.recipientName} signed receipt ${receiptReference(row.contentHash)}.`, now);
  await writeAudit(ctx, {
    tenantId: row.tenantId,
    ...(input.actorUserId ? { actorUserId: input.actorUserId } : {}),
    action: "receipt.signed",
    entityTable: "staffReceipts",
    entityId: row._id,
    beforeJson: JSON.stringify({ status: "pending" }),
    afterJson: JSON.stringify({
      status: "signed",
      signedAt: now,
      signedVia: input.via,
      signedEmail: signedEmail ?? null,
      signerName: signature.signerName,
      signatureFormat: signature.format,
      contentHash: row.contentHash,
      signatureHash,
      acknowledgmentsSigned: handoffs,
    }),
  });
  return { receiptId: row._id, signedAt: now, signatureHash };
}

async function applyDecline(ctx: MutationCtx, row: Doc<"staffReceipts">, reasonRaw: string | undefined, via: ReceiptSignedVia, actorUserId?: Id<"users">) {
  const now = Date.now();
  const reason = reasonRaw?.trim().slice(0, 400) || undefined;
  await ctx.db.patch(row._id, { status: "declined", declinedAt: now, ...(reason ? { declineReason: reason } : {}) });
  await notifyRequester(
    ctx,
    row,
    "Receipt declined",
    `${row.recipientName} declined receipt ${receiptReference(row.contentHash)}.${reason ? ` “${reason}”` : ""}`,
    now,
  );
  await writeAudit(ctx, {
    tenantId: row.tenantId,
    ...(actorUserId ? { actorUserId } : {}),
    action: "receipt.declined",
    entityTable: "staffReceipts",
    entityId: row._id,
    beforeJson: JSON.stringify({ status: "pending" }),
    afterJson: JSON.stringify({ status: "declined", declinedAt: now, via, reason: reason ?? null }),
  });
  return { receiptId: row._id };
}

async function notifyRequester(ctx: MutationCtx, row: Doc<"staffReceipts">, title: string, body: string, now: number) {
  const requester = await ctx.db.get(row.requestedByUserId);
  if (!requester || requester.tenantId !== row.tenantId || requester.isArchived) return;
  await ctx.db.insert("notifications", {
    tenantId: row.tenantId,
    userId: requester._id,
    channel: "in_app",
    severity: "info",
    title,
    body,
    href: `/receipts/${row._id}`,
    isRead: false,
    createdAt: now,
  });
}

async function ownPending(ctx: MutationCtx, receiptId: Id<"staffReceipts">) {
  const access = await requirePermission(ctx, "acknowledgments.respond");
  const row = await ctx.db.get(receiptId);
  // Another person's receipt reads as missing, so it cannot be probed or signed.
  if (!row || row.tenantId !== access.company._id || !row.recipientUserId || row.recipientUserId !== access.user._id) {
    throw itamError("NOT_FOUND", "Receipt was not found.");
  }
  if (row.status !== "pending") {
    throw itamError("BAD_REQUEST", "That receipt is no longer waiting for a signature.");
  }
  return { access, row };
}

/** Signed in to Nidus as the recipient. */
export const sign = mutation({
  args: { receiptId: v.id("staffReceipts"), ...signArgs },
  handler: async (ctx, args) => {
    const { access, row } = await ownPending(ctx, args.receiptId);
    return await applySignature(ctx, row, {
      via: "session",
      signerName: args.signerName,
      strokesJson: args.strokesJson,
      actorUserId: access.user._id,
    });
  },
});

export const decline = mutation({
  args: { receiptId: v.id("staffReceipts"), reason: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const { access, row } = await ownPending(ctx, args.receiptId);
    return await applyDecline(ctx, row, args.reason, "session", access.user._id);
  },
});

// --- Emailed link (no sign-in) -------------------------------------------------

/** The receipt a link token opens, or why it cannot. Never throws for a bad token. */
async function rowForToken(ctx: Reader, token: string) {
  if (!plausibleToken(token)) return { row: null, problem: "invalid" as const };
  const tokenHash = await hashEmailToken(token);
  const row = await ctx.db
    .query("staffReceipts")
    .withIndex("by_link_token_hash", (q) => q.eq("linkTokenHash", tokenHash))
    .unique();
  if (!row) return { row: null, problem: "invalid" as const };
  const company = await ctx.db.get(row.tenantId);
  if (!company || company.status !== "active") return { row: null, problem: "invalid" as const };
  if (!row.linkExpiresAt || row.linkExpiresAt <= Date.now()) return { row, company, problem: "expired" as const };
  return { row, company, problem: null };
}

/** Just what the person needs to check their items: no internal ids. */
function publicLine(line: ReceiptLine) {
  const invoices = line.invoices.map((invoice) => ({
    invoiceNumber: invoice.invoiceNumber,
    vendor: invoice.vendor,
    invoiceDate: invoice.invoiceDate,
  }));
  return line.kind === "asset"
    ? {
        kind: "asset" as const,
        code: line.assetTag,
        name: line.name,
        serial: line.serial,
        quantity: 1,
        unit: null,
        unitCostMinor: line.unitCostMinor,
        currency: line.currency,
        issuedAt: null,
        invoices,
      }
    : {
        kind: "stock" as const,
        code: line.sku,
        name: line.name,
        serial: null,
        quantity: line.quantity,
        unit: line.unit,
        unitCostMinor: line.unitCostMinor,
        currency: line.currency,
        issuedAt: line.issuedAt,
        invoices,
      };
}

/** Public: the page behind the emailed link. The token is the only credential. */
export const byLink = query({
  args: { token: v.string() },
  handler: async (ctx, args) => {
    const found = await rowForToken(ctx, args.token);
    if (!found.row || !found.company) return { state: "invalid" as const };
    const { row, company } = found;
    const changes = row.status === "pending" ? await changedLines(ctx, row) : [];
    const verification = await verifyReceipt(row);
    const signature = signatureView(row.signaturePayload);
    const expired = found.problem === "expired";
    return {
      state: "ok" as const,
      companyName: company.name,
      reference: receiptReference(row.contentHash),
      status: row.status,
      expired,
      recipientName: row.recipientName,
      emailedTo: row.emailedTo ?? null,
      lines: readLines(row).map(publicLine),
      changed: changes.length > 0,
      note: row.note ?? null,
      requestedByName: await nameOf(ctx, row.tenantId, row.requestedByUserId),
      requestedAt: row.requestedAt,
      signedAt: row.signedAt ?? null,
      signerName: signature?.signerName ?? null,
      linkExpiresAt: row.linkExpiresAt ?? null,
      canSign: row.status === "pending" && !expired && changes.length === 0 && verification.content,
    };
  },
});

async function pendingForToken(ctx: MutationCtx, token: string) {
  const found = await rowForToken(ctx, token);
  if (!found.row) throw itamError("NOT_FOUND", "This link is not valid. Ask IT to send it again.");
  if (found.problem === "expired") throw itamError("BAD_REQUEST", "This link has expired. Ask IT to send it again.");
  if (found.row.status !== "pending") throw itamError("BAD_REQUEST", "That receipt is no longer waiting for a signature.");
  return found.row;
}

/** Public: sign from the emailed link. Holding the link is the proof of identity. */
export const signByLink = mutation({
  args: { token: v.string(), ...signArgs },
  handler: async (ctx, args) => {
    const row = await pendingForToken(ctx, args.token);
    const result = await applySignature(ctx, row, {
      via: "email_link",
      signerName: args.signerName,
      strokesJson: args.strokesJson,
    });
    return { signedAt: result.signedAt };
  },
});

export const declineByLink = mutation({
  args: { token: v.string(), reason: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const row = await pendingForToken(ctx, args.token);
    await applyDecline(ctx, row, args.reason, "email_link");
    return { declined: true as const };
  },
});

// --- Email delivery --------------------------------------------------------------

/**
 * Stores the hash of a fresh link token (replacing any earlier link) and
 * returns what the email needs. The plaintext token never reaches a
 * mutation, the scheduler, or the database.
 */
export const attachLink = internalMutation({
  args: { receiptId: v.id("staffReceipts"), tokenHash: v.string() },
  handler: async (ctx, args) => {
    const row = await ctx.db.get(args.receiptId);
    if (!row || row.status !== "pending" || !row.emailedTo) return null;
    const company = await ctx.db.get(row.tenantId);
    if (!company || company.status !== "active") return null;
    const now = Date.now();
    const expiresAt = now + RECEIPT_LINK_TTL_MS;
    await ctx.db.patch(row._id, { linkTokenHash: args.tokenHash, linkExpiresAt: expiresAt, emailDelivery: "queued" });
    const policy = await signupPolicy(ctx);
    return {
      tenantId: row.tenantId,
      issuedAt: now,
      expiresAt,
      email: row.emailedTo,
      recipientName: row.recipientName,
      reference: receiptReference(row.contentHash),
      itemNames: readLines(row).map((line) => (line.kind === "asset" ? `${line.assetTag} ${line.name}` : `${line.quantity} ${line.unit} ${line.name}`)),
      requestedByName: await nameOf(ctx, row.tenantId, row.requestedByUserId),
      brand: await companyEmailBrand(ctx, company),
      base: publicCompanyUrl(company.slug, policy.apexDomain),
    };
  },
});

export const recordEmail = internalMutation({
  args: {
    receiptId: v.id("staffReceipts"),
    issuedAt: v.number(),
    delivery: v.union(v.literal("sent"), v.literal("failed"), v.literal("not_configured"), v.literal("skipped")),
    messageId: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const row = await ctx.db.get(args.receiptId);
    // A newer resend owns the status once it has issued its own link.
    if (!row || (row.linkExpiresAt ?? 0) !== args.issuedAt + RECEIPT_LINK_TTL_MS) return null;
    await ctx.db.patch(row._id, {
      emailDelivery: args.delivery,
      ...(args.delivery === "sent" ? { emailedAt: Date.now() } : {}),
      ...(args.messageId ? { emailMessageId: args.messageId } : {}),
    });
    return null;
  },
});

export const dispatchEmail = internalAction({
  args: { receiptId: v.id("staffReceipts") },
  handler: async (ctx, args) => {
    const token = newEmailToken();
    const context = await ctx.runMutation(internal.receipts.attachLink, {
      receiptId: args.receiptId,
      tokenHash: await hashEmailToken(token),
    });
    if (!context) return { status: "gone" as const };
    const link = `${context.base}/sign-receipt?token=${encodeURIComponent(token)}`;
    const rendered = receiptEmail(context.brand, {
      link,
      reference: context.reference,
      recipientName: context.recipientName,
      itemNames: context.itemNames,
      requestedByName: context.requestedByName,
      expiresAt: context.expiresAt,
    });
    const result = await sendEmail({
      to: context.email,
      ...rendered,
      category: "staff_receipt",
      idempotencyKey: `receipt:${args.receiptId}:${context.issuedAt}`,
      devLink: link,
    });
    const delivery =
      result.status === "sent"
        ? ("sent" as const)
        : result.status === "failed"
          ? ("failed" as const)
          : result.reason === "not_configured"
            ? ("not_configured" as const)
            : ("skipped" as const);
    await ctx.runMutation(internal.receipts.recordEmail, {
      receiptId: args.receiptId,
      issuedAt: context.issuedAt,
      delivery,
      ...(result.status === "sent" ? { messageId: result.id } : {}),
    });
    await ctx.runMutation(internal.emails.logEmail, {
      category: "staff_receipt",
      to: context.email,
      tenantId: context.tenantId,
      result,
    });
    return { status: result.status };
  },
});

// --- Manage ------------------------------------------------------------------

async function managedReceipt(ctx: MutationCtx, receiptId: Id<"staffReceipts">) {
  const access = await requireAnyScoped(ctx, [...MANAGE_PERMISSIONS]);
  await assertModuleOn(ctx, access.company._id, "receipts");
  const row = await requireCompanyDoc(await ctx.db.get(receiptId), access.company._id, "Receipt was not found.");
  if (row.recipientUserId && row.recipientUserId === access.user._id && !access.permissions.includes("admin.access")) {
    throw itamError("BAD_REQUEST", "Someone else needs to change your receipt.");
  }
  return { access, row };
}

/** Sends a fresh link to a pending receipt's recipient. The earlier link stops working. */
export const resendEmail = mutation({
  args: { receiptId: v.id("staffReceipts") },
  handler: async (ctx, args) => {
    const { access, row } = await managedReceipt(ctx, args.receiptId);
    if (row.status !== "pending") {
      throw itamError("BAD_REQUEST", "Only a receipt waiting for a signature can be sent again.");
    }
    if (!row.emailedTo) {
      throw itamError("BAD_REQUEST", "This person has no email address on file.");
    }
    await ctx.db.patch(row._id, { emailDelivery: "queued" });
    await ctx.scheduler.runAfter(0, internal.receipts.dispatchEmail, { receiptId: row._id });
    await writeAudit(ctx, {
      tenantId: row.tenantId,
      actorUserId: access.user._id,
      action: "receipt.email_resent",
      entityTable: "staffReceipts",
      entityId: row._id,
      afterJson: JSON.stringify({ emailedTo: row.emailedTo }),
    });
    return { receiptId: row._id };
  },
});

/** Withdraws a pending or signed receipt. The row and signature stay as history. */
export const revoke = mutation({
  args: { receiptId: v.id("staffReceipts"), reason: v.string() },
  handler: async (ctx, args) => {
    const { access, row } = await managedReceipt(ctx, args.receiptId);
    if (row.status !== "pending" && row.status !== "signed") {
      throw itamError("BAD_REQUEST", "Only a pending or signed receipt can be revoked.");
    }
    const reason = args.reason.trim().slice(0, 400);
    if (reason.length < 3) {
      throw itamError("BAD_REQUEST", "Say why this receipt is revoked.");
    }
    const now = Date.now();
    await ctx.db.patch(row._id, { status: "revoked", revokedAt: now, revokedByUserId: access.user._id, revokeReason: reason });
    await writeAudit(ctx, {
      tenantId: row.tenantId,
      actorUserId: access.user._id,
      action: "receipt.revoked",
      entityTable: "staffReceipts",
      entityId: row._id,
      beforeJson: JSON.stringify({ status: row.status }),
      afterJson: JSON.stringify({ status: "revoked", reason, contentHash: row.contentHash, signatureHash: row.signatureHash ?? null }),
    });
    return { receiptId: row._id };
  },
});

/**
 * Replaces a receipt with a new pending one for the same person, listing the
 * same items as they are now. Assets returned or reassigned since are left
 * off. The old receipt becomes `superseded` and keeps its signature.
 */
export const reissue = mutation({
  args: { receiptId: v.id("staffReceipts"), note: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const { access, row } = await managedReceipt(ctx, args.receiptId);
    if (row.status === "revoked" || row.status === "superseded") {
      throw itamError("BAD_REQUEST", "That receipt was already replaced or revoked.");
    }
    const recipient = await resolveRecipient(
      ctx,
      access.company._id,
      row.recipientUserId ? { userId: row.recipientUserId } : { personId: row.recipientPersonId },
    );
    const changed = new Set((await changedLines(ctx, row)).map((change) => change.index));
    const kept: ReceiptLine[] = readLines(row).filter((_, index) => !changed.has(index));
    if (kept.length === 0) {
      throw itamError("BAD_REQUEST", "Nothing on this receipt is still with this person. Revoke it instead.");
    }
    const lines = await buildLines(
      ctx,
      access.company._id,
      recipient,
      {
        assignmentIds: kept.flatMap((line) => (line.kind === "asset" ? [line.custodyAssignmentId as Id<"custodyAssignments">] : [])),
        stockMovementIds: kept.flatMap((line) => (line.kind === "stock" ? [line.stockMovementId as Id<"stockMovements">] : [])),
      },
      access,
    );
    const created = await insertReceipt(ctx, {
      tenantId: access.company._id,
      actorUserId: access.user._id,
      recipient,
      lines,
      note: args.note ?? row.note,
      supersedesReceiptId: row._id,
    });
    await ctx.db.patch(row._id, { status: "superseded", supersededByReceiptId: created.receiptId });
    await writeAudit(ctx, {
      tenantId: row.tenantId,
      actorUserId: access.user._id,
      action: "receipt.superseded",
      entityTable: "staffReceipts",
      entityId: row._id,
      beforeJson: JSON.stringify({ status: row.status }),
      afterJson: JSON.stringify({
        status: "superseded",
        supersededByReceiptId: created.receiptId,
        droppedLines: changed.size,
      }),
    });
    return { ...created, droppedLines: changed.size };
  },
});

/**
 * Admins only: removes the receipt row for good. Its emailed link stops
 * working. The audit row keeps a full copy (items, signature, hashes) so the
 * deletion itself is on record. Handoffs it completed stay complete.
 */
export const remove = mutation({
  args: { receiptId: v.id("staffReceipts"), reason: v.string() },
  handler: async (ctx, args) => {
    const access = await requirePermission(ctx, "admin.access");
    await assertModuleOn(ctx, access.company._id, "receipts");
    const row = await requireCompanyDoc(await ctx.db.get(args.receiptId), access.company._id, "Receipt was not found.");
    const reason = args.reason.trim().slice(0, 400);
    if (reason.length < 3) {
      throw itamError("BAD_REQUEST", "Say why this receipt is deleted.");
    }
    const { linkTokenHash: _token, ...kept } = row;
    await ctx.db.delete(row._id);
    await writeAudit(ctx, {
      tenantId: row.tenantId,
      actorUserId: access.user._id,
      action: "receipt.deleted",
      entityTable: "staffReceipts",
      entityId: row._id,
      beforeJson: JSON.stringify(kept),
      afterJson: JSON.stringify({ deleted: true, reason }),
    });
    return { receiptId: row._id };
  },
});
