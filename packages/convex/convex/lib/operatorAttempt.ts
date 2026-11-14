import type { Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import { writeAudit } from "./audit";
import { queueSecurityNotice } from "./email/notices";
import { attemptLockedUntil, clearAttemptWindow, noteAllowedFailure } from "./attemptWindow";
import { normalizeClientIp } from "./clientIp";
import {
  operatorByEmail,
  operatorBySubject,
  recordOperatorSessionFactor,
  revokeOperatorSessionFactors,
} from "./platformAuth";
import { totpCounterFresh } from "./totp";

type DbCtx = QueryCtx | MutationCtx;

export type OperatorNext = "enroll" | "totp";

export function normalizeAttemptEmail(email: string) {
  return email.trim().toLowerCase().slice(0, 120);
}

export function boundedAttemptNow(nowMs: number | undefined) {
  const now = nowMs ?? Date.now();
  if (!Number.isFinite(now) || now < 0) {
    return Date.now();
  }
  return now;
}

export function cleanAttemptIp(value: string | undefined) {
  return normalizeClientIp(value);
}

export function passwordAttemptKeys(email: string, clientIp: string | null) {
  const keys = [`operator-sign-in:email:${normalizeAttemptEmail(email)}`];
  if (clientIp) {
    keys.push(`operator-sign-in:ip:${clientIp}`);
  }
  return keys;
}

export function totpAttemptKeys(operatorId: string, clientIp: string | null) {
  const keys = [`operator-totp:operator:${operatorId}`];
  if (clientIp) {
    keys.push(`operator-totp:ip:${clientIp}`);
  }
  return keys;
}

export async function gateForKeys(ctx: DbCtx, keys: string[], now: number) {
  let retryAt: number | null = null;
  for (const key of keys) {
    const until = await attemptLockedUntil(ctx, key, now);
    if (until !== null && (retryAt === null || until > retryAt)) {
      retryAt = until;
    }
  }
  return { allowed: retryAt === null, retryAt };
}

async function clearKeys(ctx: MutationCtx, keys: string[]) {
  for (const key of keys) {
    await clearAttemptWindow(ctx, key);
  }
}

async function recordFailures(
  ctx: MutationCtx,
  keys: string[],
  operatorId: Id<"platformOperators"> | undefined,
  scope: "email" | "totp",
  now: number,
) {
  let retryAt: number | null = null;
  for (const key of keys) {
    const noted = await noteAllowedFailure(ctx, key, now);
    if (noted.until !== null && (retryAt === null || noted.until > retryAt)) {
      retryAt = noted.until;
    }
    if (noted.shouldAudit && operatorId) {
      await writeAudit(ctx, {
        actorOperatorId: operatorId,
        action: "platform.sign_in_locked",
        entityTable: "platformOperators",
        entityId: operatorId,
        afterJson: JSON.stringify({
          scope: key.includes(":ip:") ? "ip" : scope,
          retryAt: noted.until,
        }),
      });
    }
  }
  return retryAt;
}

export async function loadPasswordMaterial(ctx: DbCtx, email: string) {
  const operator = await operatorByEmail(ctx, normalizeAttemptEmail(email));
  if (!operator || operator.disabledAt) {
    return {
      kind: "absent" as const,
      email: null,
      displayName: null,
      setupCodeHash: null,
      betterAuthUserId: null,
    };
  }
  if (!operator.betterAuthUserId) {
    return {
      kind: "setup" as const,
      email: operator.email,
      displayName: operator.displayName,
      setupCodeHash: operator.setupCodeHash ?? null,
      betterAuthUserId: null,
    };
  }
  return {
    kind: "password" as const,
    email: operator.email,
    displayName: operator.displayName,
    setupCodeHash: null,
    betterAuthUserId: operator.betterAuthUserId,
  };
}

export async function commitPasswordAttempt(
  ctx: MutationCtx,
  args: {
    email: string;
    clientIp: string | null;
    matched: boolean;
    betterAuthUserId?: string;
    now: number;
  },
) {
  const email = normalizeAttemptEmail(args.email);
  const keys = passwordAttemptKeys(email, args.clientIp);
  const gate = await gateForKeys(ctx, keys, args.now);
  if (!gate.allowed) {
    return { status: "locked" as const, retryAt: gate.retryAt, next: null, email: null };
  }
  const operator = await operatorByEmail(ctx, email);
  if (!operator || operator.disabledAt) {
    await recordFailures(ctx, keys, operator?._id, "email", args.now);
    return { status: "mismatch" as const, retryAt: null, next: null, email: null };
  }
  if (!args.matched) {
    const retryAt = await recordFailures(ctx, keys, operator._id, "email", args.now);
    return { status: "mismatch" as const, retryAt, next: null, email: null };
  }
  if (
    args.betterAuthUserId &&
    operator.betterAuthUserId &&
    operator.betterAuthUserId !== args.betterAuthUserId
  ) {
    return { status: "unavailable" as const, retryAt: null, next: null, email: null };
  }
  await clearKeys(ctx, keys);
  await revokeOperatorSessionFactors(ctx, operator._id);
  await ctx.db.patch(operator._id, {
    ...(args.betterAuthUserId ? { betterAuthUserId: args.betterAuthUserId } : {}),
    totpVerifiedAt: undefined,
    passkeyVerifiedAt: undefined,
    setupCodeHash: undefined,
    updatedAt: args.now,
  });
  const next: OperatorNext = operator.totpEnrolled ? "totp" : "enroll";
  return { status: "ok" as const, retryAt: null, next, email: operator.email };
}

/** Counts a direct Better Auth `/sign-in/email` hit for an active operator. */
export async function recordDirectOperatorPasswordBlock(ctx: MutationCtx, email: string, now: number) {
  const operator = await operatorByEmail(ctx, normalizeAttemptEmail(email));
  if (!operator || operator.disabledAt) {
    return { blocked: false as const, status: "ok" as const };
  }
  const result = await commitPasswordAttempt(ctx, {
    email: operator.email,
    clientIp: null,
    matched: false,
    now,
  });
  return { blocked: true as const, status: result.status };
}

export async function loadTotpMaterial(
  ctx: DbCtx,
  betterAuthUserId: string,
  purpose: "enroll" | "verify" | "replace",
) {
  const operator = await operatorBySubject(ctx, betterAuthUserId);
  if (!operator || operator.disabledAt || !operator.totpSecret) {
    return { pending: false, secret: null };
  }
  const pending =
    purpose === "enroll" ? !operator.totpEnrolled : operator.totpEnrolled;
  return { pending, secret: pending ? operator.totpSecret : null };
}

export async function commitTotpAttempt(
  ctx: MutationCtx,
  args: {
    betterAuthUserId?: string;
    email?: string;
    purpose: "enroll" | "verify" | "replace";
    matched: boolean;
    /** Time-step counter the code matched. Required for a match to count. */
    counter?: number | null;
    /** Better Auth session that entered the code. Only it gets console access. */
    sessionId?: string | null;
    clientIp: string | null;
    now: number;
  },
) {
  const operator = args.betterAuthUserId
    ? await operatorBySubject(ctx, args.betterAuthUserId)
    : args.email
      ? await operatorByEmail(ctx, normalizeAttemptEmail(args.email))
      : null;
  if (!operator || operator.disabledAt) {
    return { status: "unavailable" as const, retryAt: null };
  }
  const keys = totpAttemptKeys(operator._id, args.clientIp);
  const gate = await gateForKeys(ctx, keys, args.now);
  if (!gate.allowed) {
    return { status: "locked" as const, retryAt: gate.retryAt };
  }
  const secretReady = Boolean(operator.totpSecret);
  const pending =
    secretReady &&
    (args.purpose === "enroll" ? !operator.totpEnrolled : operator.totpEnrolled);
  if (!pending) {
    return { status: "unavailable" as const, retryAt: null };
  }
  // A code that was already accepted once (same or older time step) is a replay.
  const fresh = args.matched && totpCounterFresh(args.counter, operator.totpLastCounter);
  if (!fresh) {
    const retryAt = await recordFailures(ctx, keys, operator._id, "totp", args.now);
    return { status: "mismatch" as const, retryAt };
  }
  await clearKeys(ctx, keys);
  if (args.purpose === "enroll") {
    await ctx.db.patch(operator._id, {
      totpEnrolled: true,
      totpVerifiedAt: args.now,
      totpLastCounter: args.counter ?? undefined,
      updatedAt: args.now,
    });
    if (args.sessionId) {
      await recordOperatorSessionFactor(ctx, { operatorId: operator._id, sessionId: args.sessionId, method: "totp", now: args.now });
    }
    await writeAudit(ctx, {
      actorOperatorId: operator._id,
      action: "platform.totp_enrolled",
      entityTable: "platformOperators",
      entityId: operator._id,
      afterJson: JSON.stringify({ enrolled: true }),
    });
  } else if (args.purpose === "replace") {
    await ctx.db.patch(operator._id, {
      totpSecret: undefined,
      totpEnrolled: false,
      totpVerifiedAt: undefined,
      totpLastCounter: undefined,
      updatedAt: args.now,
    });
    await revokeOperatorSessionFactors(ctx, operator._id);
    await writeAudit(ctx, {
      actorOperatorId: operator._id,
      action: "platform.totp_reset",
      entityTable: "platformOperators",
      entityId: operator._id,
      afterJson: JSON.stringify({ reset: true }),
    });
    await queueSecurityNotice(ctx, { to: operator.email, event: "two_step_disabled", detail: "Authenticator app removed so a new one can be added" });
  } else {
    await ctx.db.patch(operator._id, {
      totpVerifiedAt: args.now,
      totpLastCounter: args.counter ?? undefined,
      updatedAt: args.now,
    });
    if (args.sessionId) {
      await recordOperatorSessionFactor(ctx, { operatorId: operator._id, sessionId: args.sessionId, method: "totp", now: args.now });
    }
  }
  return { status: "ok" as const, retryAt: null };
}
