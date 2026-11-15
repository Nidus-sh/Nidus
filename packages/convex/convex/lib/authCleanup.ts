import type { UserIdentity } from "convex/server";
import { components, internal } from "../_generated/api";
import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import { writeAudit } from "./audit";

/**
 * Better Auth rows live in the `betterAuth` component, not in app tables.
 * These helpers remove a company user's sign-in records so a deactivated,
 * archived, or deleted user cannot keep using an existing session.
 */

const PAGE = 100;
/** Bounded so one mutation never runs away on a user with many sessions. */
const MAX_PAGES = 4;

type OwnedModel = "session" | "account" | "twoFactor" | "oauthAccessToken" | "oauthConsent";

/** True for placeholder ids given to users who have not signed in yet. */
export function isPendingAuthId(betterAuthUserId: string) {
  return !betterAuthUserId || betterAuthUserId.startsWith("pending:");
}

/**
 * True when no other Nidus record still points at this Better Auth user.
 * `users.by_better_auth_user_id` is unique per deployment, but an operator
 * row could share the id, so both are checked.
 */
export async function authUserIsExclusive(ctx: MutationCtx, betterAuthUserId: string, exceptUserId: string) {
  const others = await ctx.db
    .query("users")
    .withIndex("by_better_auth_user_id", (q) => q.eq("betterAuthUserId", betterAuthUserId))
    .take(5);
  if (others.some((row) => row._id !== exceptUserId)) {
    return false;
  }
  const operator = await ctx.db
    .query("platformOperators")
    .withIndex("by_better_auth_user", (q) => q.eq("betterAuthUserId", betterAuthUserId))
    .first();
  return operator === null;
}

async function deleteOwnedCounted(
  ctx: MutationCtx,
  model: OwnedModel,
  betterAuthUserId: string,
  exceptId?: string,
) {
  const where = [
    { field: "userId" as const, operator: "eq" as const, value: betterAuthUserId },
    ...(exceptId ? [{ field: "_id" as const, operator: "not_in" as const, value: [exceptId], connector: "AND" as const }] : []),
  ];
  let count = 0;
  for (let page = 0; page < MAX_PAGES; page += 1) {
    const result = await ctx.runMutation(components.betterAuth.adapter.deleteMany, {
      input: { model, where },
      paginationOpts: { numItems: PAGE, cursor: null },
    });
    count += result.count;
    if (result.isDone || result.count < PAGE) {
      return { count, done: true };
    }
  }
  return { count, done: false };
}

async function deleteOwned(ctx: MutationCtx, model: OwnedModel, betterAuthUserId: string) {
  return (await deleteOwnedCounted(ctx, model, betterAuthUserId)).done;
}

/** Ends every Better Auth session of this user. Returns false if more remain. */
export async function revokeAuthSessions(ctx: MutationCtx, betterAuthUserId: string) {
  if (isPendingAuthId(betterAuthUserId)) {
    return true;
  }
  return await deleteOwned(ctx, "session", betterAuthUserId);
}

/**
 * Deletes the Better Auth user with its sessions, accounts, and 2FA rows.
 * Returns false when a bounded pass did not finish; call again.
 */
export async function purgeAuthUser(ctx: MutationCtx, betterAuthUserId: string) {
  if (isPendingAuthId(betterAuthUserId)) {
    return true;
  }
  const models: OwnedModel[] = ["session", "account", "twoFactor", "oauthAccessToken", "oauthConsent"];
  for (const model of models) {
    if (!(await deleteOwned(ctx, model, betterAuthUserId))) {
      return false;
    }
  }
  try {
    await ctx.runMutation(components.betterAuth.adapter.deleteMany, {
      input: { model: "user", where: [{ field: "_id", operator: "eq", value: betterAuthUserId }] },
      paginationOpts: { numItems: 1, cursor: null },
    });
  } catch {
    // Not a valid Better Auth id (or already gone): nothing left to remove.
  }
  return true;
}

/**
 * How long the session that changed its own password keeps working. The
 * browser already holds a fresh session cookie, but its Convex client reuses
 * the JWT it has until just before that JWT expires (15 minutes, set by the
 * Convex Better Auth plugin), then fetches a new one with the new cookie.
 * Deleting the old session sooner would sign that tab out. Add a margin.
 */
export const CURRENT_SESSION_GRACE_MS = 17 * 60 * 1000;

export type SessionRevocationReason =
  | "password_changed"
  | "password_reset_by_admin"
  | "temp_password_issued";

/**
 * Ends a company user's Better Auth sessions after their credentials changed,
 * and records it in the audit log. `keepSessionId` is the session making the
 * change: it is retired after CURRENT_SESSION_GRACE_MS instead of at once
 * (the caller has already issued that device a fresh session). A Better Auth
 * user shared with another Nidus record (for example an operator) is left
 * alone, as on deactivation.
 */
export async function revokeSessionsAfterCredentialChange(
  ctx: MutationCtx,
  args: {
    user: Doc<"users">;
    reason: SessionRevocationReason;
    actorUserId?: Id<"users">;
    actorOperatorId?: Id<"platformOperators">;
    keepSessionId?: string;
  },
) {
  const { user } = args;
  if (isPendingAuthId(user.betterAuthUserId)) {
    return { revoked: 0, skipped: true };
  }
  if (!(await authUserIsExclusive(ctx, user.betterAuthUserId, user._id))) {
    return { revoked: 0, skipped: true };
  }
  const result = await deleteOwnedCounted(ctx, "session", user.betterAuthUserId, args.keepSessionId);
  if (!result.done) {
    await ctx.scheduler.runAfter(0, internal.companyUsers.continueSessionRevocation, {
      betterAuthUserId: user.betterAuthUserId,
      ...(args.keepSessionId ? { exceptSessionId: args.keepSessionId } : {}),
    });
  }
  const retiresAt = args.keepSessionId ? Date.now() + CURRENT_SESSION_GRACE_MS : null;
  if (args.keepSessionId) {
    await ctx.scheduler.runAfter(CURRENT_SESSION_GRACE_MS, internal.companyUsers.retireSession, {
      betterAuthUserId: user.betterAuthUserId,
      sessionId: args.keepSessionId,
    });
  }
  await writeAudit(ctx, {
    tenantId: user.tenantId,
    ...(args.actorUserId ? { actorUserId: args.actorUserId } : {}),
    ...(args.actorOperatorId ? { actorOperatorId: args.actorOperatorId } : {}),
    action: "auth.sessions_revoked",
    entityTable: "users",
    entityId: user._id,
    metadataJson: JSON.stringify({
      reason: args.reason,
      revoked: result.count,
      complete: result.done,
      currentSessionRetiresAt: retiresAt,
    }),
  });
  return { revoked: result.count, skipped: false };
}

/** Deletes more sessions of a user, a bounded pass at a time. */
export async function continueRevokingSessions(ctx: MutationCtx, betterAuthUserId: string, exceptSessionId?: string) {
  return (await deleteOwnedCounted(ctx, "session", betterAuthUserId, exceptSessionId)).done;
}

/**
 * "Sign out of other devices": ends every session of this Better Auth user
 * except the one making the request. Schedules more passes if needed.
 */
export async function endOtherSessions(ctx: MutationCtx, betterAuthUserId: string, currentSessionId: string) {
  if (isPendingAuthId(betterAuthUserId)) {
    return { ended: 0, complete: true };
  }
  const result = await deleteOwnedCounted(ctx, "session", betterAuthUserId, currentSessionId);
  if (!result.done) {
    await ctx.scheduler.runAfter(0, internal.companyUsers.continueSessionRevocation, {
      betterAuthUserId,
      exceptSessionId: currentSessionId,
    });
  }
  return { ended: result.count, complete: result.done };
}

/** Deletes one session, only if it still belongs to this Better Auth user. */
export async function deleteOneSession(ctx: MutationCtx, betterAuthUserId: string, sessionId: string) {
  try {
    await ctx.runMutation(components.betterAuth.adapter.deleteMany, {
      input: {
        model: "session",
        where: [
          { field: "_id", operator: "eq", value: sessionId },
          { field: "userId", operator: "eq", value: betterAuthUserId, connector: "AND" },
        ],
      },
      paginationOpts: { numItems: 1, cursor: null },
    });
  } catch {
    // Not a valid session id, or already gone.
  }
}

/**
 * False when the JWT's Better Auth session no longer exists, so a revoked
 * session stops working at once instead of when its JWT expires. Tokens
 * minted by the Convex plugin always carry `sessionId`; a token without it
 * (test identities) skips the check.
 */
export async function sessionIsLive(ctx: QueryCtx | MutationCtx, identity: UserIdentity) {
  const sessionId = (identity as { sessionId?: unknown }).sessionId;
  if (typeof sessionId !== "string" || sessionId.length === 0) {
    return true;
  }
  try {
    const row = (await ctx.runQuery(components.betterAuth.adapter.findOne, {
      model: "session",
      where: [{ field: "_id", operator: "eq", value: sessionId }],
    })) as { userId?: unknown } | null;
    return row !== null && row.userId === identity.subject;
  } catch {
    return false;
  }
}
