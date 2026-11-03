import { components } from "../_generated/api";
import type { MutationCtx } from "../_generated/server";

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

async function deleteOwned(ctx: MutationCtx, model: OwnedModel, betterAuthUserId: string) {
  for (let page = 0; page < MAX_PAGES; page += 1) {
    const result = await ctx.runMutation(components.betterAuth.adapter.deleteMany, {
      input: { model, where: [{ field: "userId", operator: "eq", value: betterAuthUserId }] },
      paginationOpts: { numItems: PAGE, cursor: null },
    });
    if (result.isDone || result.count < PAGE) {
      return true;
    }
  }
  return false;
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
