import { entryIsEditable, type EntryStatus } from "@itam/shared";
import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import { resolveHolder } from "./assignees";
import { itamError } from "./errors";
import { hasFeature, type CompanyModules } from "./features";
import { notifyUsers } from "./notifyFanout";

type Reader = QueryCtx | MutationCtx;

/**
 * Mileage trips and time entries share one approval flow (#91):
 * draft → submitted → approved or rejected → paid. With the Approvals module
 * off an entry is approved when saved. Approved and paid entries are locked;
 * an approver reopens one by rejecting it.
 */
export type EntryTable = "mileageTrips" | "timeEntries";
type Entry = Doc<"mileageTrips"> | Doc<"timeEntries">;

export type EntryActor = {
  user: Doc<"users">;
  company: Doc<"tenants">;
  permissions: readonly string[];
  modules: CompanyModules;
};

export function canManageEntries(actor: { permissions: readonly string[] }) {
  return actor.permissions.includes("timesheets.approve");
}

/** The account holder an entry belongs to, when it has one. */
export function entryOwnerId(entry: Entry): Id<"users"> | undefined {
  return "driverName" in entry ? entry.driverUserId : (entry as Doc<"timeEntries">).userId;
}

/**
 * Who the entry is for. Default is the caller. Someone else needs
 * timesheets.approve; a directory-only person is allowed, so an approver can
 * log for staff who never sign in.
 */
export async function resolveEntryPerson(
  ctx: Reader,
  actor: EntryActor,
  input: { userId?: Id<"users">; personId?: Id<"directoryPeople"> },
) {
  if (!input.userId && !input.personId) {
    return { userId: actor.user._id, personId: undefined, name: actor.user.displayName };
  }
  if (input.userId === actor.user._id && !input.personId) {
    return { userId: actor.user._id, personId: undefined, name: actor.user.displayName };
  }
  const holder = await resolveHolder(ctx, actor.company._id, input);
  if (holder.userId !== actor.user._id && !canManageEntries(actor)) {
    throw itamError("FORBIDDEN", "You can only log your own entries.");
  }
  return { userId: holder.userId, personId: holder.userId ? undefined : holder.personId, name: holder.displayName };
}

/** The entry, in the company, that the caller may see: their own, or any for an approver. */
export async function requireEntry<T extends EntryTable>(ctx: Reader, actor: EntryActor, _table: T, id: Id<T>) {
  const entry = (await ctx.db.get(id)) as unknown as (Doc<T> & Entry) | null;
  if (!entry || entry.tenantId !== actor.company._id) {
    throw itamError("NOT_FOUND", "That entry was not found.");
  }
  const owner = entryOwnerId(entry);
  if (owner !== actor.user._id && entry.createdByUserId !== actor.user._id && !canManageEntries(actor)) {
    throw itamError("NOT_FOUND", "That entry was not found.");
  }
  return entry;
}

/** Status for a newly saved or edited entry. */
export function savedStatus(modules: CompanyModules, submit: boolean): EntryStatus {
  if (!hasFeature(modules, "approvals")) return "approved";
  return submit ? "submitted" : "draft";
}

/** Owners edit while draft or rejected; approvers may also edit a submitted one. */
export function assertEditable(actor: EntryActor, entry: Entry) {
  if (entryIsEditable(entry.status)) return;
  if (entry.status === "submitted" && canManageEntries(actor)) return;
  if (!hasFeature(actor.modules, "approvals") && entry.status === "approved") return;
  throw itamError("BAD_REQUEST", "This entry is locked. An approver can reject it to reopen it.");
}

export type Decision = "submit" | "approve" | "reject" | "pay" | "reopen";

/**
 * Apply one decision to one entry, checking who may make it. Returns the new
 * status, or null when the entry was already there.
 */
export function applyDecision(
  actor: EntryActor,
  entry: Entry,
  decision: Decision,
): { status: EntryStatus; patch: Record<string, unknown> } | null {
  const now = Date.now();
  const manager = canManageEntries(actor);
  const owner = entryOwnerId(entry) === actor.user._id || entry.createdByUserId === actor.user._id;
  switch (decision) {
    case "submit":
      if (!hasFeature(actor.modules, "approvals")) throw itamError("BAD_REQUEST", "Approvals are turned off; entries count when saved.");
      if (!owner && !manager) throw itamError("FORBIDDEN", "Only the owner can submit this entry.");
      if (entry.status === "submitted") return null;
      if (!entryIsEditable(entry.status)) throw itamError("BAD_REQUEST", "Only a draft or rejected entry can be submitted.");
      return { status: "submitted", patch: { status: "submitted", submittedAt: now, rejectReason: undefined } };
    case "approve":
      if (!manager) throw itamError("FORBIDDEN", "Missing permission timesheets.approve.");
      if (entry.status === "approved") return null;
      if (entry.status !== "submitted" && entry.status !== "draft" && entry.status !== "rejected") {
        throw itamError("BAD_REQUEST", "Only an entry waiting for approval can be approved.");
      }
      return {
        status: "approved",
        patch: { status: "approved", decidedAt: now, decidedByUserId: actor.user._id, rejectReason: undefined },
      };
    case "reject":
      if (!manager) throw itamError("FORBIDDEN", "Missing permission timesheets.approve.");
      if (entry.status === "rejected") return null;
      if (entry.status === "paid") throw itamError("BAD_REQUEST", "A paid entry cannot be rejected.");
      return { status: "rejected", patch: { status: "rejected", decidedAt: now, decidedByUserId: actor.user._id } };
    case "pay":
      if (!manager) throw itamError("FORBIDDEN", "Missing permission timesheets.approve.");
      if (entry.status === "paid") return null;
      if (entry.status !== "approved") throw itamError("BAD_REQUEST", "Only an approved entry can be marked paid.");
      return { status: "paid", patch: { status: "paid", paidAt: now } };
    case "reopen":
      if (!manager) throw itamError("FORBIDDEN", "Missing permission timesheets.approve.");
      if (entry.status !== "paid") return null;
      return { status: "approved", patch: { status: "approved", paidAt: undefined } };
  }
}

/** Account holders who may approve entries in a company. */
export async function approverIds(ctx: Reader, tenantId: Id<"tenants">) {
  const grants = await ctx.db
    .query("userRoleGrants")
    .withIndex("by_company", (q) => q.eq("tenantId", tenantId))
    .take(1000);
  const approving = new Map<string, boolean>();
  const users = new Set<Id<"users">>();
  for (const grant of grants) {
    let allowed = approving.get(grant.roleId);
    if (allowed === undefined) {
      const row = await ctx.db
        .query("rolePermissions")
        .withIndex("by_role_and_permission", (q) => q.eq("roleId", grant.roleId).eq("permission", "timesheets.approve"))
        .first();
      allowed = Boolean(row);
      approving.set(grant.roleId, allowed);
    }
    if (allowed) users.add(grant.userId);
  }
  return [...users];
}

/** In-app and email notice for approvers when entries are submitted. */
export async function notifySubmitted(ctx: MutationCtx, actor: EntryActor, what: string, count: number) {
  const approvers = (await approverIds(ctx, actor.company._id)).filter((id) => id !== actor.user._id);
  if (approvers.length === 0) return;
  const now = Date.now();
  await notifyUsers(ctx, {
    tenantId: actor.company._id,
    userIds: approvers,
    severity: "info",
    title: `${actor.user.displayName} submitted ${count} ${what}`,
    body: `Open Approvals in Nidus to approve or reject ${count === 1 ? "it" : "them"}.`,
    href: "/approvals",
    digestKey: `entries_submitted:${actor.user._id}:${now}`,
    ruleKey: "entries_submitted",
    channels: ["email"],
    now,
  });
}

/** Tell the entry's owner it was approved or rejected. */
export async function notifyDecision(
  ctx: MutationCtx,
  actor: EntryActor,
  ownerId: Id<"users"> | undefined,
  decision: "approved" | "rejected",
  what: string,
  reason?: string,
) {
  if (!ownerId || ownerId === actor.user._id) return;
  const now = Date.now();
  await notifyUsers(ctx, {
    tenantId: actor.company._id,
    userIds: [ownerId],
    severity: "info",
    title: `Your ${what} ${decision === "approved" ? "was approved" : "was rejected"}`,
    body: decision === "rejected" && reason ? `Reason: ${reason}` : `${actor.user.displayName} ${decision} it.`,
    href: what.includes("time") ? "/time" : "/mileage",
    digestKey: `entry_${decision}:${ownerId}:${now}`,
    ruleKey: `entries_${decision}`,
    channels: ["email"],
    now,
  });
}
