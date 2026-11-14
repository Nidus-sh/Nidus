import { internal } from "../_generated/api";
import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import { itamError } from "./errors";
import { isLocalAdminEmail, localDevBypassEnabled } from "./localDevBypass";

const EMAIL_PATHS = new Set(["/sign-in/email", "/sign-up/email"]);
const TOTP_SATISFACTION_MS = 12 * 60 * 60 * 1000;

type Reader = QueryCtx | MutationCtx;

export function platformAdminEmail() {
  return process.env.ITAM_PLATFORM_ADMIN_EMAIL?.trim().toLowerCase() ?? "";
}

export function platformEmailAuthConfigured() {
  return platformAdminEmail().length > 0;
}

export function normalizeOperatorEmail(email: unknown) {
  if (typeof email !== "string") {
    return "";
  }
  return email.trim().toLowerCase();
}

function isEmailCredentialPath(path: string) {
  const normalized = path.split("?")[0]?.replace(/\/$/, "") ?? "";
  return EMAIL_PATHS.has(normalized);
}

function hasDb(ctx: unknown): ctx is Reader {
  return Boolean(
    ctx &&
      typeof ctx === "object" &&
      "db" in ctx &&
      ctx.db &&
      typeof (ctx as { db?: { query?: unknown } }).db?.query === "function",
  );
}

function hasRunQuery(ctx: unknown): ctx is {
  runQuery: (ref: typeof internal.platform.emailSignInAllowed, args: { email: string }) => Promise<{
    allowed: boolean;
    reason: string;
  }>;
} {
  return Boolean(ctx && typeof ctx === "object" && "runQuery" in ctx && typeof (ctx as { runQuery?: unknown }).runQuery === "function");
}

function hasRunMutation(ctx: unknown): ctx is {
  runMutation: (ref: typeof internal.platform.clearTotpForEmail, args: { email: string }) => Promise<unknown>;
} {
  return Boolean(
    ctx &&
      typeof ctx === "object" &&
      "runMutation" in ctx &&
      typeof (ctx as { runMutation?: unknown }).runMutation === "function",
  );
}

export async function operatorByEmail(ctx: Reader, email: string) {
  const normalized = normalizeOperatorEmail(email);
  if (!normalized) {
    return null;
  }
  return await ctx.db
    .query("platformOperators")
    .withIndex("by_email", (q) => q.eq("email", normalized))
    .unique();
}

export async function operatorBySubject(ctx: Reader, betterAuthUserId: string) {
  if (!betterAuthUserId) {
    return null;
  }
  return await ctx.db
    .query("platformOperators")
    .withIndex("by_better_auth_user", (q) => q.eq("betterAuthUserId", betterAuthUserId))
    .unique();
}

function active(operator: Doc<"platformOperators"> | null) {
  return Boolean(operator && !operator.disabledAt);
}

/** Null means this email may use email/password. Otherwise the rejection message. */
export async function platformEmailDecision(ctx: Reader, email: string) {
  const normalized = normalizeOperatorEmail(email);
  const operator = normalized ? await operatorByEmail(ctx, normalized) : null;
  if (active(operator)) {
    return null;
  }
  const bootstrap = platformAdminEmail();
  if (bootstrap && normalized === bootstrap) {
    const existing = await ctx.db.query("platformOperators").take(1);
    if (existing.length === 0) {
      return null;
    }
  }
  if (localDevBypassEnabled()) {
    return "Local email sign-in is only the preview admin account.";
  }
  if (platformEmailAuthConfigured()) {
    return "Email and password sign-in is only for the platform operator.";
  }
  return "Email and password sign-in is disabled.";
}

/**
 * Email/password is the platform operator path, plus the existing localhost
 * preview admin. Customer addresses are rejected. Microsoft callbacks are not
 * email routes and are left alone.
 */
export async function emailCredentialRejection(ctx: unknown, path: string, email: unknown) {
  if (!isEmailCredentialPath(path)) {
    return null;
  }
  const normalized = normalizeOperatorEmail(email);
  if (localDevBypassEnabled() && isLocalAdminEmail(normalized)) {
    return null;
  }
  if (hasDb(ctx)) {
    return await platformEmailDecision(ctx, normalized);
  }
  if (hasRunQuery(ctx)) {
    const result = await ctx.runQuery(internal.platform.emailSignInAllowed, { email: normalized });
    return result.allowed ? null : result.reason;
  }
  if (platformAdminEmail() && normalized === platformAdminEmail()) {
    return null;
  }
  if (localDevBypassEnabled()) {
    return "Local email sign-in is only the preview admin account.";
  }
  if (platformEmailAuthConfigured()) {
    return "Email and password sign-in is only for the platform operator.";
  }
  return "Email and password sign-in is disabled.";
}

export function isEmailSignInPath(path: string) {
  const normalized = path.split("?")[0]?.replace(/\/$/, "") ?? "";
  return normalized === "/sign-in/email";
}

export async function clearPlatformTotp(ctx: unknown, email: unknown) {
  const normalized = normalizeOperatorEmail(email);
  if (!normalized) {
    return;
  }
  if (hasDb(ctx)) {
    const operator = await operatorByEmail(ctx, normalized);
    if (!operator) {
      return;
    }
    await revokeOperatorSessionFactors(ctx as MutationCtx, operator._id);
    if (!operator.totpVerifiedAt && !operator.passkeyVerifiedAt) {
      return;
    }
    await (ctx as MutationCtx).db.patch(operator._id, {
      totpVerifiedAt: undefined,
      passkeyVerifiedAt: undefined,
      updatedAt: Date.now(),
    });
    return;
  }
  if (hasRunMutation(ctx)) {
    await ctx.runMutation(internal.platform.clearTotpForEmail, { email: normalized });
  }
}

function freshFactor(at: number | undefined, now: number) {
  return at !== undefined && now >= at && now - at < TOTP_SATISFACTION_MS;
}

/** The Better Auth session id carried in the Convex JWT (`sessionId` claim). */
export function identitySessionId(identity: { [key: string]: unknown } | null | undefined) {
  const value = identity?.sessionId;
  return typeof value === "string" && value.length > 0 && value.length <= 200 ? value : null;
}

export async function sessionFactorFor(ctx: Reader, sessionId: string | null) {
  if (!sessionId) {
    return null;
  }
  return await ctx.db
    .query("operatorSessionFactors")
    .withIndex("by_session", (q) => q.eq("sessionId", sessionId))
    .unique();
}

/** Marks one session as having passed TOTP or a passkey. Other sessions stay locked. */
export async function recordOperatorSessionFactor(
  ctx: MutationCtx,
  args: { operatorId: Id<"platformOperators">; sessionId: string; method: "totp" | "passkey"; now: number },
) {
  const existing = await sessionFactorFor(ctx, args.sessionId);
  if (existing) {
    if (existing.operatorId !== args.operatorId) {
      await ctx.db.delete(existing._id);
    } else {
      await ctx.db.patch(existing._id, { method: args.method, verifiedAt: args.now });
      return;
    }
  }
  await ctx.db.insert("operatorSessionFactors", {
    operatorId: args.operatorId,
    sessionId: args.sessionId,
    method: args.method,
    verifiedAt: args.now,
  });
  // Drop rows that can no longer unlock anything so the table stays small.
  const rows = await ctx.db
    .query("operatorSessionFactors")
    .withIndex("by_operator", (q) => q.eq("operatorId", args.operatorId))
    .take(100);
  for (const row of rows) {
    if (!freshFactor(row.verifiedAt, args.now)) {
      await ctx.db.delete(row._id);
    }
  }
}

/** Locks the console on every session of this operator. */
export async function revokeOperatorSessionFactors(ctx: MutationCtx, operatorId: Id<"platformOperators">) {
  const rows = await ctx.db
    .query("operatorSessionFactors")
    .withIndex("by_operator", (q) => q.eq("operatorId", operatorId))
    .take(200);
  for (const row of rows) {
    await ctx.db.delete(row._id);
  }
}

/**
 * Password+TOTP or a passkey assertion on this same session in the last 12
 * hours. TOTP must already be enrolled. A factor from another session does not count.
 */
export function consoleUnlocked(
  operator: { _id?: Id<"platformOperators">; totpEnrolled: boolean },
  factor: { operatorId: Id<"platformOperators">; verifiedAt: number } | null,
  now = Date.now(),
) {
  if (!operator.totpEnrolled || !factor) {
    return false;
  }
  if (operator._id !== undefined && factor.operatorId !== operator._id) {
    return false;
  }
  return freshFactor(factor.verifiedAt, now);
}

export async function assertNotPlatformOperator(
  ctx: Reader,
  args: { betterAuthUserId: string; email?: string },
) {
  const bySubject = await operatorBySubject(ctx, args.betterAuthUserId);
  if (active(bySubject)) {
    throw itamError("FORBIDDEN", "Platform operators are not company users.");
  }
  if (args.email) {
    const byEmail = await operatorByEmail(ctx, args.email);
    if (active(byEmail)) {
      throw itamError("FORBIDDEN", "Platform operators are not company users.");
    }
  }
}
