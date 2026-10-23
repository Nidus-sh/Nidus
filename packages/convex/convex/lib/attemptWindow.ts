import type { MutationCtx, QueryCtx } from "../_generated/server";

/** Failures older than this no longer count, so a lock cannot outlive the window. */
export const ATTEMPT_WINDOW_MS = 15 * 60 * 1000;

const MAX_STAMPS = 24;

type DbCtx = QueryCtx | MutationCtx;

export function backoffMs(failureCount: number) {
  if (failureCount < 5) {
    return 0;
  }
  if (failureCount < 8) {
    return 30_000;
  }
  if (failureCount < 12) {
    return 2 * 60 * 1000;
  }
  return ATTEMPT_WINDOW_MS;
}

export function tierFor(failureCount: number) {
  if (failureCount >= 12) {
    return 3;
  }
  if (failureCount >= 8) {
    return 2;
  }
  if (failureCount >= 5) {
    return 1;
  }
  return 0;
}

export function activeFailures(failures: number[], now: number) {
  return failures.filter((stamp) => stamp <= now && now - stamp < ATTEMPT_WINDOW_MS).slice(-MAX_STAMPS);
}

/** Millisecond timestamp when the next attempt is allowed, or null when it is allowed now. */
export function lockedUntil(failures: number[], now: number) {
  const recent = activeFailures(failures, now);
  const delay = backoffMs(recent.length);
  if (delay === 0 || recent.length === 0) {
    return null;
  }
  const until = recent[recent.length - 1]! + delay;
  return until > now ? until : null;
}

async function windowRow(ctx: DbCtx, key: string) {
  return await ctx.db
    .query("authAttemptWindows")
    .withIndex("by_key", (q) => q.eq("key", key))
    .unique();
}

export async function attemptLockedUntil(ctx: DbCtx, key: string, now: number) {
  const row = await windowRow(ctx, key);
  return lockedUntil(row?.failures ?? [], now);
}

/**
 * Records one allowed failure. Requests that are already inside a backoff must
 * not call this, or an attacker could keep sliding the window forward.
 */
export async function noteAllowedFailure(ctx: MutationCtx, key: string, now: number) {
  const row = await windowRow(ctx, key);
  const before = activeFailures(row?.failures ?? [], now);
  const failures = [...before, now].slice(-MAX_STAMPS);
  const until = lockedUntil(failures, now);
  const shouldAudit = tierFor(failures.length) > tierFor(before.length);
  if (!row) {
    await ctx.db.insert("authAttemptWindows", { key, failures, updatedAt: now });
  } else {
    await ctx.db.patch(row._id, { failures, updatedAt: now });
  }
  return { until, shouldAudit };
}

export async function clearAttemptWindow(ctx: MutationCtx, key: string) {
  const row = await windowRow(ctx, key);
  if (row) {
    await ctx.db.delete(row._id);
  }
}
