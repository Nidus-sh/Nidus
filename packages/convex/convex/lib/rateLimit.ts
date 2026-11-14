/**
 * Fixed-window rate limits in the `rateLimitBuckets` table (#103). A check
 * and its increments run in one mutation, so concurrent callers cannot both
 * slip under a limit (Convex retries the loser).
 */
import type { MutationCtx } from "../_generated/server";

export type RateLimit = {
  /** Bucket key, e.g. "maps:user:<id>". */
  key: string;
  windowMs: number;
  max: number;
  /** What the person reads when this limit is hit. */
  message: string;
};

export type RateLimitResult = { ok: true } | { ok: false; message: string; retryAt: number };

function windowStart(now: number, windowMs: number) {
  return Math.floor(now / windowMs) * windowMs;
}

/**
 * Spend `amount` against every limit, or none of them: if any limit would go
 * over, nothing is counted and the first one hit is returned.
 */
export async function consumeRateLimits(
  ctx: MutationCtx,
  limits: readonly RateLimit[],
  amount: number,
  now = Date.now(),
): Promise<RateLimitResult> {
  const rows = [];
  for (const limit of limits) {
    const start = windowStart(now, limit.windowMs);
    const row = await ctx.db
      .query("rateLimitBuckets")
      .withIndex("by_key_and_window", (q) => q.eq("key", limit.key).eq("windowStart", start))
      .unique();
    if ((row?.count ?? 0) + amount > limit.max) {
      return { ok: false, message: limit.message, retryAt: start + limit.windowMs };
    }
    rows.push({ limit, start, row });
  }
  for (const { limit, start, row } of rows) {
    if (row) {
      await ctx.db.patch(row._id, { count: row.count + amount });
    } else {
      await ctx.db.insert("rateLimitBuckets", { key: limit.key, windowStart: start, count: amount });
    }
  }
  return { ok: true };
}

/** Deletes buckets whose window started before `before`, a page at a time. Returns how many it removed. */
export async function pruneRateLimitBuckets(ctx: MutationCtx, before: number, limit = 500) {
  const rows = await ctx.db
    .query("rateLimitBuckets")
    .withIndex("by_window", (q) => q.lt("windowStart", before))
    .take(limit);
  for (const row of rows) await ctx.db.delete(row._id);
  return rows.length;
}
