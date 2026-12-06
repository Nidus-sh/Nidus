import { v } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel";
import { internalMutation, internalQuery, mutation, type MutationCtx, type QueryCtx } from "./_generated/server";
import { requirePermission } from "./lib/access";
import { attemptLockedUntil, clearAttemptWindow, noteAllowedFailure } from "./lib/attemptWindow";
import { writeAudit } from "./lib/audit";
import { revokeAuthSessions } from "./lib/authCleanup";
import { normalizeClientIp } from "./lib/clientIp";
import { companyBySlug } from "./lib/company";
import { queueSecurityNotice } from "./lib/email/notices";
import { emailReady } from "./lib/email/send";
import {
  ADMIN_RESET_TTL_MS,
  hashEmailToken,
  isTokenLive,
  issueEmailToken,
  plausibleToken,
  revokeOperatorTokens,
  revokeUserTokens,
} from "./lib/email/tokens";
import { itamError } from "./lib/errors";
import { isStoredPasswordHash } from "./lib/password";
import { operatorByEmail, revokeOperatorSessionFactors } from "./lib/platformAuth";
import { requireReadyOperator } from "./platform";
import { passwordSignInEnabled } from "./lib/sso";

type Ctx = QueryCtx | MutationCtx;

function cleanEmail(value: string) {
  return value.trim().toLowerCase().slice(0, 120);
}

/**
 * Self-service requests count every request (not just failures) in the
 * shared attempt window: five free per 15 minutes per address and per IP,
 * then backoff. Over the limit the request is silently dropped.
 */
async function throttled(ctx: MutationCtx, keys: string[], now: number) {
  for (const key of keys) {
    if (await attemptLockedUntil(ctx, key, now)) return true;
  }
  for (const key of keys) await noteAllowedFailure(ctx, key, now);
  return false;
}

async function tokenRow(ctx: Ctx, token: string) {
  if (!plausibleToken(token)) return null;
  const tokenHash = await hashEmailToken(token);
  const row = await ctx.db
    .query("emailTokens")
    .withIndex("by_token_hash", (q) => q.eq("tokenHash", tokenHash))
    .unique();
  return isTokenLive(row, Date.now()) ? row : null;
}

async function companyCredential(ctx: Ctx, company: Doc<"tenants">, userId: Id<"users">) {
  const user = await ctx.db.get(userId);
  if (!user || user.tenantId !== company._id || user.isArchived || !user.accountEnabled) return null;
  const cred = await ctx.db.query("companyCredentials").withIndex("by_user", (q) => q.eq("userId", userId)).unique();
  if (!cred || cred.disabledAt) return null;
  return { user, cred };
}

// --- Company users --------------------------------------------------------

/** Called by `POST /api/auth/company/password-reset/request`. Always looks the same to the caller. */
export const requestCompanyReset = internalMutation({
  args: { slug: v.string(), email: v.string(), clientIp: v.optional(v.string()) },
  returns: v.null(),
  handler: async (ctx, args) => {
    const now = Date.now();
    const slug = args.slug.trim().toLowerCase();
    const email = cleanEmail(args.email);
    const ip = normalizeClientIp(args.clientIp);
    const keys = [`password-reset:company:${slug}:${email}`, ...(ip ? [`password-reset:ip:${ip}`] : [])];
    if (await throttled(ctx, keys, now)) return null;
    const company = await companyBySlug(ctx, slug);
    if (!company || company.status !== "active" || !passwordSignInEnabled(company)) return null;
    const cred = await ctx.db
      .query("companyCredentials")
      .withIndex("by_company_and_email", (q) => q.eq("tenantId", company._id).eq("email", email))
      .unique();
    if (!cred || cred.disabledAt || cred.invitePending) return null;
    const found = await companyCredential(ctx, company, cred.userId);
    if (!found) return null;
    // Only confirmed addresses get reset links: an address an admin mistyped
    // must not be able to take the account over.
    if (!cred.emailVerifiedAt) {
      await writeAudit(ctx, {
        tenantId: company._id, actorUserId: cred.userId, action: "auth.password_reset_unverified",
        entityTable: "users", entityId: cred.userId,
      });
      return null;
    }
    await issueEmailToken(ctx, { purpose: "company_password_reset", email: cred.email, tenantId: company._id, userId: cred.userId });
    await writeAudit(ctx, {
      tenantId: company._id, actorUserId: cred.userId, action: "auth.password_reset_requested",
      entityTable: "users", entityId: cred.userId,
    });
    return null;
  },
});

/** Before hashing: is this link good for this company, and which email (for password rules)? */
export const companyTokenMaterial = internalQuery({
  args: { token: v.string(), slug: v.string() },
  returns: v.object({ ok: v.boolean(), email: v.union(v.string(), v.null()) }),
  handler: async (ctx, args) => {
    const row = await tokenRow(ctx, args.token);
    if (!row || (row.purpose !== "company_password_reset" && row.purpose !== "company_invite") || !row.tenantId || !row.userId) {
      return { ok: false, email: null };
    }
    const company = await ctx.db.get(row.tenantId);
    if (!company || company.slug !== args.slug.trim().toLowerCase() || company.status !== "active" || !passwordSignInEnabled(company)) {
      return { ok: false, email: null };
    }
    const found = await companyCredential(ctx, company, row.userId);
    return found ? { ok: true, email: found.cred.email } : { ok: false, email: null };
  },
});

/**
 * Sets the new password from a reset or invite link, in one transaction:
 * burns the link, stores the hash, confirms the email, and signs every
 * existing session out. Two-step verification stays on.
 */
export const commitCompanyToken = internalMutation({
  args: { token: v.string(), slug: v.string(), newPasswordHash: v.string() },
  returns: v.object({ ok: v.boolean(), purpose: v.union(v.string(), v.null()) }),
  handler: async (ctx, args) => {
    const now = Date.now();
    const row = await tokenRow(ctx, args.token);
    if (!row || (row.purpose !== "company_password_reset" && row.purpose !== "company_invite") || !row.tenantId || !row.userId) {
      return { ok: false, purpose: null };
    }
    const company = await ctx.db.get(row.tenantId);
    if (!company || company.slug !== args.slug.trim().toLowerCase() || company.status !== "active" || !passwordSignInEnabled(company)) {
      return { ok: false, purpose: null };
    }
    const found = await companyCredential(ctx, company, row.userId);
    if (!found || !isStoredPasswordHash(args.newPasswordHash)) {
      return { ok: false, purpose: null };
    }
    await ctx.db.patch(row._id, { usedAt: now });
    await ctx.db.patch(found.cred._id, {
      passwordHash: args.newPasswordHash,
      passwordSetAt: now,
      mustChangePassword: undefined,
      invitePending: undefined,
      ...(found.cred.email === row.email ? { emailVerifiedAt: now } : {}),
      updatedAt: now,
    });
    await revokeUserTokens(ctx, found.user._id, ["company_password_reset", "company_invite"], now);
    await clearAttemptWindow(ctx, `company-sign-in:email:${company.slug}:${found.cred.email}`);
    await revokeAuthSessions(ctx, found.user.betterAuthUserId);
    const invite = row.purpose === "company_invite";
    await writeAudit(ctx, {
      tenantId: company._id, actorUserId: found.user._id,
      action: invite ? "auth.invite_accepted" : "auth.password_reset_completed",
      entityTable: "users", entityId: found.user._id,
    });
    if (!invite) {
      await queueSecurityNotice(ctx, { to: found.cred.email, event: "password_reset", tenantId: company._id });
    }
    return { ok: true, purpose: row.purpose };
  },
});

/** Company admin: email a person a link to choose their own password. */
export const sendCompanyResetLink = mutation({
  args: { userId: v.id("users") },
  returns: v.object({ email: v.string(), kind: v.union(v.literal("reset"), v.literal("invite")) }),
  handler: async (ctx, args) => {
    const access = await requirePermission(ctx, "admin.access");
    const company = access.company;
    if (!passwordSignInEnabled(company)) throw itamError("FORBIDDEN", "This company uses Microsoft Entra SSO.");
    if (!emailReady()) throw itamError("MISCONFIGURED", "Email is not set up on this deployment yet. Set a password instead.");
    const found = await companyCredential(ctx, company, args.userId);
    if (!found) throw itamError("NOT_FOUND", "That person has no password sign-in.");
    const invite = found.cred.invitePending === true;
    await issueEmailToken(ctx, {
      purpose: invite ? "company_invite" : "company_password_reset",
      email: found.cred.email,
      tenantId: company._id,
      userId: found.user._id,
      invitedBy: access.user.displayName,
      ...(invite ? {} : { ttlMs: ADMIN_RESET_TTL_MS }),
    });
    await writeAudit(ctx, {
      tenantId: company._id, actorUserId: access.user._id,
      action: invite ? "company_user.invite_sent" : "company_user.reset_link_sent",
      entityTable: "users", entityId: found.user._id,
      afterJson: JSON.stringify({ email: found.cred.email }),
    });
    return { email: found.cred.email, kind: invite ? ("invite" as const) : ("reset" as const) };
  },
});

// --- Platform operators ---------------------------------------------------

/** Called by `POST /api/auth/operator/password-reset/request`. Always looks the same to the caller. */
export const requestOperatorReset = internalMutation({
  args: { email: v.string(), clientIp: v.optional(v.string()) },
  returns: v.null(),
  handler: async (ctx, args) => {
    const now = Date.now();
    const email = cleanEmail(args.email);
    const ip = normalizeClientIp(args.clientIp);
    const keys = [`password-reset:operator:${email}`, ...(ip ? [`password-reset:ip:${ip}`] : [])];
    if (await throttled(ctx, keys, now)) return null;
    const operator = await operatorByEmail(ctx, email);
    if (!operator || operator.disabledAt || !operator.betterAuthUserId) return null;
    await issueEmailToken(ctx, { purpose: "operator_password_reset", email: operator.email, operatorId: operator._id });
    await writeAudit(ctx, {
      actorOperatorId: operator._id, action: "platform.operator_password_reset_requested",
      entityTable: "platformOperators", entityId: operator._id,
    });
    return null;
  },
});

export const operatorTokenMaterial = internalQuery({
  args: { token: v.string() },
  returns: v.object({
    ok: v.boolean(),
    purpose: v.union(v.literal("operator_password_reset"), v.literal("operator_invite"), v.null()),
    email: v.union(v.string(), v.null()),
    displayName: v.union(v.string(), v.null()),
    betterAuthUserId: v.union(v.string(), v.null()),
  }),
  handler: async (ctx, args) => {
    const none = { ok: false, purpose: null, email: null, displayName: null, betterAuthUserId: null };
    const row = await tokenRow(ctx, args.token);
    if (!row || !row.operatorId || (row.purpose !== "operator_password_reset" && row.purpose !== "operator_invite")) return none;
    const operator = await ctx.db.get(row.operatorId);
    if (!operator || operator.disabledAt || operator.email !== row.email) return none;
    if (row.purpose === "operator_password_reset" && !operator.betterAuthUserId) return none;
    if (row.purpose === "operator_invite" && operator.betterAuthUserId) return none;
    return {
      ok: true,
      purpose: row.purpose,
      email: operator.email,
      displayName: operator.displayName,
      betterAuthUserId: operator.betterAuthUserId ?? null,
    };
  },
});

/**
 * Burns an operator link before the endpoint writes the Better Auth
 * password, so a link can never be used twice. Binds a newly created Better
 * Auth user on invite, clears the one-time setup code, signs out every
 * session, and drops the second-factor proof so the console asks again.
 */
export const commitOperatorToken = internalMutation({
  args: { token: v.string(), betterAuthUserId: v.string() },
  returns: v.object({ ok: v.boolean() }),
  handler: async (ctx, args) => {
    const now = Date.now();
    const row = await tokenRow(ctx, args.token);
    if (!row || !row.operatorId || (row.purpose !== "operator_password_reset" && row.purpose !== "operator_invite")) {
      return { ok: false };
    }
    const operator = await ctx.db.get(row.operatorId);
    if (!operator || operator.disabledAt || operator.email !== row.email) return { ok: false };
    if (row.purpose === "operator_password_reset" && operator.betterAuthUserId !== args.betterAuthUserId) return { ok: false };
    if (row.purpose === "operator_invite" && operator.betterAuthUserId) return { ok: false };
    await ctx.db.patch(row._id, { usedAt: now });
    await revokeOperatorTokens(ctx, operator._id, ["operator_password_reset", "operator_invite"], now);
    await ctx.db.patch(operator._id, {
      betterAuthUserId: args.betterAuthUserId,
      setupCodeHash: undefined,
      totpVerifiedAt: undefined,
      passkeyVerifiedAt: undefined,
      updatedAt: now,
    });
    await revokeOperatorSessionFactors(ctx, operator._id);
    await revokeAuthSessions(ctx, args.betterAuthUserId);
    await clearAttemptWindow(ctx, `operator-sign-in:email:${operator.email}`);
    const invite = row.purpose === "operator_invite";
    await writeAudit(ctx, {
      actorOperatorId: operator._id,
      action: invite ? "platform.operator_invite_accepted" : "platform.operator_password_reset_completed",
      entityTable: "platformOperators", entityId: operator._id,
    });
    if (!invite) await queueSecurityNotice(ctx, { to: operator.email, event: "password_reset" });
    return { ok: true };
  },
});

/** Operator console: email a pending operator a fresh invite link. */
export const resendOperatorInvite = mutation({
  args: { operatorId: v.id("platformOperators") },
  returns: v.object({ email: v.string() }),
  handler: async (ctx, args) => {
    const { operator: actor } = await requireReadyOperator(ctx);
    if (!emailReady()) throw itamError("MISCONFIGURED", "Email is not set up on this deployment yet.");
    const target = await ctx.db.get(args.operatorId);
    if (!target || target.disabledAt) throw itamError("NOT_FOUND", "That operator was not found.");
    if (target.betterAuthUserId) throw itamError("BAD_REQUEST", "That operator already set a password. They can use Forgot password.");
    await issueEmailToken(ctx, { purpose: "operator_invite", email: target.email, operatorId: target._id, invitedBy: actor.displayName });
    await writeAudit(ctx, {
      actorOperatorId: actor._id, action: "platform.operator_invite_sent",
      entityTable: "platformOperators", entityId: target._id,
    });
    return { email: target.email };
  },
});
