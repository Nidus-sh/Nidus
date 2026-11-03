import { checkDisplayName } from "@itam/shared";
import { components } from "../_generated/api";
import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";
import { authUserIsExclusive, isPendingAuthId } from "./authCleanup";
import { writeAudit } from "./audit";
import { itamError } from "./errors";

/** Validates a chosen display name or throws BAD_REQUEST with a readable message. */
export function requireDisplayName(value: string) {
  const checked = checkDisplayName(value);
  if (!checked.ok) {
    throw itamError("BAD_REQUEST", checked.message);
  }
  return checked.name;
}

/**
 * Mirrors a name onto the Better Auth user so session data (and anything that
 * reads `user.name`) matches. Skipped for placeholder ids and for Better Auth
 * users that another Nidus record shares.
 */
export async function syncBetterAuthName(
  ctx: MutationCtx,
  betterAuthUserId: string | undefined,
  name: string,
  exceptUserId: string,
) {
  if (!betterAuthUserId || isPendingAuthId(betterAuthUserId)) {
    return;
  }
  if (!(await authUserIsExclusive(ctx, betterAuthUserId, exceptUserId))) {
    return;
  }
  await writeBetterAuthName(ctx, betterAuthUserId, name);
}

/** Unguarded write of `user.name` on the Better Auth user. Callers check ownership. */
export async function writeBetterAuthName(ctx: MutationCtx, betterAuthUserId: string, name: string) {
  const existing = await ctx.runQuery(components.betterAuth.adapter.findOne, {
    model: "user",
    where: [{ field: "_id", operator: "eq", value: betterAuthUserId }],
  });
  if (!existing) {
    return;
  }
  await ctx.runMutation(components.betterAuth.adapter.updateOne, {
    input: {
      model: "user",
      where: [{ field: "_id", operator: "eq", value: betterAuthUserId }],
      update: { name, updatedAt: Date.now() },
    },
  });
}

type Actor =
  | { kind: "self"; userId: Id<"users"> }
  | { kind: "admin"; userId: Id<"users"> }
  | { kind: "operator"; operatorId: Id<"platformOperators"> };

const ACTIONS: Record<Actor["kind"], string> = {
  self: "user.display_name_changed",
  admin: "company_user.display_name_changed",
  operator: "platform.tenant_user_display_name_changed",
};

/**
 * Sets a company user's display name. `next === null` means "follow the
 * directory again": only allowed when Entra has reported a name. Writes the
 * Nidus row, the Better Auth user, and one audit event.
 */
export async function changeUserDisplayName(ctx: MutationCtx, user: Doc<"users">, next: string | null, actor: Actor) {
  if (user.isArchived) {
    throw itamError("BAD_REQUEST", "This person is archived.");
  }
  const now = Date.now();
  let name: string;
  let edited: number | undefined;
  if (next === null) {
    if (!user.entraObjectId || !user.directoryDisplayName) {
      throw itamError("BAD_REQUEST", "There is no directory name to go back to yet.");
    }
    name = user.directoryDisplayName;
    edited = undefined;
  } else {
    name = requireDisplayName(next);
    edited = now;
  }
  const before = { displayName: user.displayName, custom: user.displayNameEditedAt !== undefined };
  const after = { displayName: name, custom: edited !== undefined };
  if (before.displayName === after.displayName && before.custom === after.custom) {
    return { displayName: name, changed: false };
  }
  await ctx.db.patch(user._id, { displayName: name, displayNameEditedAt: edited, updatedAt: now });
  await syncBetterAuthName(ctx, user.betterAuthUserId, name, user._id);
  await writeAudit(ctx, {
    tenantId: user.tenantId,
    ...(actor.kind === "operator" ? { actorOperatorId: actor.operatorId } : { actorUserId: actor.userId }),
    action: ACTIONS[actor.kind],
    entityTable: "users",
    entityId: user._id,
    beforeJson: JSON.stringify(before),
    afterJson: JSON.stringify(after),
  });
  return { displayName: name, changed: true };
}
