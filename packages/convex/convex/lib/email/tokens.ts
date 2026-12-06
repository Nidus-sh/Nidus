import { bytesToBase64Url, companyUrl } from "@itam/shared";
import { internal } from "../../_generated/api";
import type { Doc, Id } from "../../_generated/dataModel";
import type { MutationCtx } from "../../_generated/server";

export type EmailTokenPurpose = Doc<"emailTokens">["purpose"];

export const TOKEN_TTL_MS: Record<EmailTokenPurpose, number> = {
  company_password_reset: 30 * 60 * 1000,
  operator_password_reset: 30 * 60 * 1000,
  company_invite: 7 * 24 * 60 * 60 * 1000,
  operator_invite: 3 * 24 * 60 * 60 * 1000,
  company_email_verify: 24 * 60 * 60 * 1000,
};

/** An admin-sent reset link lives longer than a self-service one. */
export const ADMIN_RESET_TTL_MS = 24 * 60 * 60 * 1000;

/** 32 random bytes, URL-safe. */
export function newEmailToken() {
  return bytesToBase64Url(crypto.getRandomValues(new Uint8Array(32)));
}

export async function hashEmailToken(token: string) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token));
  return bytesToBase64Url(new Uint8Array(digest));
}

/** A token the browser sent: shape-checked before any hashing or lookup. */
export function plausibleToken(token: unknown): token is string {
  return typeof token === "string" && /^[A-Za-z0-9_-]{40,64}$/.test(token);
}

/** The apex site (operator console lives at `/platform`). */
export function apexUrl(apex: string) {
  return companyUrl("x", apex, process.env.SITE_URL ?? null).replace("://x.", "://");
}

export function tokenPath(purpose: EmailTokenPurpose) {
  switch (purpose) {
    case "company_password_reset":
      return "/reset-password";
    case "company_invite":
      return "/accept-invite";
    case "company_email_verify":
      return "/verify-email";
    case "operator_password_reset":
      return "/platform/reset-password";
    case "operator_invite":
      return "/platform/accept-invite";
  }
}

export function isTokenLive(row: Doc<"emailTokens"> | null, now: number): row is Doc<"emailTokens"> {
  return Boolean(row && row.tokenHash && !row.usedAt && !row.revokedAt && row.expiresAt > now);
}

/**
 * Newest token rows read per user (or operator) and purpose when revoking.
 * Each new link revokes the ones before it, so older rows are never live.
 */
const LIVE_TOKEN_SCAN = 50;

/**
 * Stores a token row (no hash yet), revokes older live links of the same
 * purpose for the same person, and schedules the delivery action, which
 * generates the token, stores its hash, and sends the email. The plaintext
 * never passes through a mutation, the scheduler, or the database.
 */
export async function issueEmailToken(
  ctx: MutationCtx,
  input: {
    purpose: EmailTokenPurpose;
    email: string;
    tenantId?: Id<"tenants">;
    userId?: Id<"users">;
    operatorId?: Id<"platformOperators">;
    invitedBy?: string;
    ttlMs?: number;
    /** False when the caller sends it itself with `emails.deliverToken` (to report the result). */
    schedule?: boolean;
  },
) {
  const now = Date.now();
  const previous = input.userId
    ? await ctx.db
        .query("emailTokens")
        .withIndex("by_user_and_purpose", (q) => q.eq("userId", input.userId).eq("purpose", input.purpose))
        .order("desc")
        .take(LIVE_TOKEN_SCAN)
    : input.operatorId
      ? await ctx.db
          .query("emailTokens")
          .withIndex("by_operator_and_purpose", (q) => q.eq("operatorId", input.operatorId).eq("purpose", input.purpose))
          .order("desc")
          .take(LIVE_TOKEN_SCAN)
      : [];
  for (const row of previous) {
    if (!row.usedAt && !row.revokedAt && row.expiresAt > now) {
      await ctx.db.patch(row._id, { revokedAt: now });
    }
  }
  const tokenId = await ctx.db.insert("emailTokens", {
    purpose: input.purpose,
    tokenHash: "",
    email: input.email,
    ...(input.tenantId ? { tenantId: input.tenantId } : {}),
    ...(input.userId ? { userId: input.userId } : {}),
    ...(input.operatorId ? { operatorId: input.operatorId } : {}),
    ...(input.invitedBy ? { invitedBy: input.invitedBy } : {}),
    expiresAt: now + (input.ttlMs ?? TOKEN_TTL_MS[input.purpose]),
    createdAt: now,
  });
  if (input.schedule !== false) {
    await ctx.scheduler.runAfter(0, internal.emails.deliverToken, { tokenId });
  }
  return tokenId;
}

/** Revokes every live link of these purposes for one company user (e.g. after a successful reset). */
export async function revokeUserTokens(ctx: MutationCtx, userId: Id<"users">, purposes: EmailTokenPurpose[], now: number) {
  for (const purpose of purposes) {
    const rows = await ctx.db
      .query("emailTokens")
      .withIndex("by_user_and_purpose", (q) => q.eq("userId", userId).eq("purpose", purpose))
      .order("desc")
      .take(LIVE_TOKEN_SCAN);
    for (const row of rows) {
      if (!row.usedAt && !row.revokedAt && row.expiresAt > now) await ctx.db.patch(row._id, { revokedAt: now });
    }
  }
}

export async function revokeOperatorTokens(ctx: MutationCtx, operatorId: Id<"platformOperators">, purposes: EmailTokenPurpose[], now: number) {
  for (const purpose of purposes) {
    const rows = await ctx.db
      .query("emailTokens")
      .withIndex("by_operator_and_purpose", (q) => q.eq("operatorId", operatorId).eq("purpose", purpose))
      .order("desc")
      .take(LIVE_TOKEN_SCAN);
    for (const row of rows) {
      if (!row.usedAt && !row.revokedAt && row.expiresAt > now) await ctx.db.patch(row._id, { revokedAt: now });
    }
  }
}
