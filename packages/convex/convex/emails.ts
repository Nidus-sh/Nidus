import { v } from "convex/values";
import { internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import {
  internalAction,
  internalMutation,
  internalQuery,
  mutation,
  query,
  type MutationCtx,
  type QueryCtx,
} from "./_generated/server";
import { requireActor } from "./lib/access";
import { writeAudit } from "./lib/audit";
import { companyEmailBrand } from "./lib/email/brand";
import { emailReady, sendEmail, type EmailResult } from "./lib/email/send";
import {
  inviteEmail,
  NIDUS_BRAND,
  passwordResetEmail,
  securityNoticeEmail,
  verifyEmailEmail,
  type SecurityEvent,
} from "./lib/email/templates";
import {
  apexUrl,
  hashEmailToken,
  isTokenLive,
  issueEmailToken,
  newEmailToken,
  plausibleToken,
  tokenPath,
} from "./lib/email/tokens";
import { itamError } from "./lib/errors";
import { readUnsubscribeToken, UNSUBSCRIBE_LABEL } from "./lib/email/unsubscribe";
import { listSubscribed, setListSubscribed } from "./lib/notifyPrefs";
import { passwordSignInEnabled } from "./lib/sso";
import { publicCompanyUrl, signupPolicy } from "./lib/tenets";

type Reader = QueryCtx | MutationCtx;

const securityEvent = v.union(
  v.literal("password_changed"),
  v.literal("password_reset"),
  v.literal("password_reset_by_admin"),
  v.literal("two_step_enabled"),
  v.literal("two_step_disabled"),
  v.literal("recovery_codes_regenerated"),
  v.literal("passkey_added"),
  v.literal("passkey_removed"),
  v.literal("email_verified"),
);

async function baseUrlFor(ctx: Reader, company: Doc<"tenants"> | null) {
  const policy = await signupPolicy(ctx);
  return company ? publicCompanyUrl(company.slug, policy.apexDomain) : apexUrl(policy.apexDomain);
}

/** Whether outbound email would actually send. Admin and operator screens use it to offer invite links. */
export const emailStatus = query({
  args: {},
  returns: v.object({ ready: v.boolean() }),
  handler: async () => ({ ready: emailReady() }),
});

// --- Token delivery -------------------------------------------------------

export const attachTokenHash = internalMutation({
  args: { tokenId: v.id("emailTokens"), tokenHash: v.string() },
  handler: async (ctx, args) => {
    const row = await ctx.db.get(args.tokenId);
    const now = Date.now();
    if (!row || row.tokenHash || row.usedAt || row.revokedAt || row.expiresAt <= now) {
      return null;
    }
    await ctx.db.patch(row._id, { tokenHash: args.tokenHash });
    const company = row.tenantId ? await ctx.db.get(row.tenantId) : null;
    const base = await baseUrlFor(ctx, company);
    return {
      purpose: row.purpose,
      email: row.email,
      tenantId: row.tenantId ?? null,
      invitedBy: row.invitedBy ?? null,
      ttlMs: row.expiresAt - row.createdAt,
      base,
      brand: company ? await companyEmailBrand(ctx, company) : NIDUS_BRAND,
      owner: Boolean(company && row.userId && company.ownerUserId === row.userId),
    };
  },
});

/**
 * Generates the token in memory, stores only its hash, and emails the link.
 * Runs scheduled (self-service requests, so the HTTP response timing does
 * not reveal whether an account exists) or directly from an action that
 * wants the result (operator provisioning).
 */
export const deliverToken = internalAction({
  args: { tokenId: v.id("emailTokens") },
  handler: async (ctx, args): Promise<{ status: EmailResult["status"] | "gone" }> => {
    const token = newEmailToken();
    const context = await ctx.runMutation(internal.emails.attachTokenHash, {
      tokenId: args.tokenId,
      tokenHash: await hashEmailToken(token),
    });
    if (!context) {
      return { status: "gone" };
    }
    const link = `${context.base}${tokenPath(context.purpose)}?token=${encodeURIComponent(token)}`;
    const audience = context.purpose.startsWith("operator") ? ("operator" as const) : ("company" as const);
    const rendered =
      context.purpose === "company_password_reset" || context.purpose === "operator_password_reset"
        ? passwordResetEmail(context.brand, { link, ttlMs: context.ttlMs, audience })
        : context.purpose === "company_email_verify"
          ? verifyEmailEmail(context.brand, { link, ttlMs: context.ttlMs })
          : inviteEmail(context.brand, {
              link,
              ttlMs: context.ttlMs,
              audience: audience === "operator" ? "operator" : context.owner ? "owner" : "company",
              invitedBy: context.invitedBy,
              signInUrl: audience === "operator" ? `${context.base}/platform/sign-in` : context.base,
            });
    const result = await sendEmail({
      to: context.email,
      ...rendered,
      category: context.purpose,
      idempotencyKey: `token:${args.tokenId}`,
      devLink: link,
    });
    await ctx.runMutation(internal.emails.logEmail, {
      category: context.purpose,
      to: context.email,
      ...(context.tenantId ? { tenantId: context.tenantId } : {}),
      result,
    });
    return { status: result.status };
  },
});

const emailResult = v.union(
  v.object({ status: v.literal("sent"), id: v.string() }),
  v.object({ status: v.literal("skipped"), reason: v.string() }),
  v.object({ status: v.literal("failed"), reason: v.string(), httpStatus: v.optional(v.number()) }),
);

export const logEmail = internalMutation({
  args: { category: v.string(), to: v.string(), tenantId: v.optional(v.id("tenants")), result: emailResult },
  handler: async (ctx, args) => {
    const r = args.result;
    await ctx.db.insert("emailLog", {
      category: args.category.slice(0, 60),
      to: args.to.slice(0, 254),
      ...(args.tenantId ? { tenantId: args.tenantId } : {}),
      status: r.status,
      ...(r.status === "sent" ? { providerId: r.id } : {}),
      ...(r.status !== "sent" ? { reason: r.status === "failed" && r.httpStatus ? `${r.reason}:${r.httpStatus}` : r.reason } : {}),
      createdAt: Date.now(),
    });
    return null;
  },
});

// --- Security notices -----------------------------------------------------

export const noticeContext = internalQuery({
  args: { tenantId: v.optional(v.id("tenants")) },
  handler: async (ctx, args) => {
    const company = args.tenantId ? await ctx.db.get(args.tenantId) : null;
    const base = await baseUrlFor(ctx, company);
    return {
      brand: company ? await companyEmailBrand(ctx, company) : NIDUS_BRAND,
      manageUrl: company ? `${base}/profile` : `${base}/platform`,
    };
  },
});

export const sendSecurityNotice = internalAction({
  args: {
    to: v.string(),
    event: securityEvent,
    occurredAt: v.number(),
    tenantId: v.optional(v.id("tenants")),
    detail: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const context = await ctx.runQuery(internal.emails.noticeContext, args.tenantId ? { tenantId: args.tenantId } : {});
    const rendered = securityNoticeEmail(context.brand, {
      event: args.event as SecurityEvent,
      detail: args.detail ?? null,
      occurredAt: args.occurredAt,
      manageUrl: context.manageUrl,
    });
    const result = await sendEmail({
      to: args.to,
      ...rendered,
      category: `security_${args.event}`,
      idempotencyKey: `notice:${args.event}:${args.to}:${args.occurredAt}`,
    });
    await ctx.runMutation(internal.emails.logEmail, {
      category: `security_${args.event}`,
      to: args.to,
      ...(args.tenantId ? { tenantId: args.tenantId } : {}),
      result,
    });
    return { status: result.status };
  },
});

// --- Link pages -----------------------------------------------------------

async function liveRow(ctx: Reader, token: string) {
  if (!plausibleToken(token)) return null;
  const hash = await hashEmailToken(token);
  const found = await ctx.db
    .query("emailTokens")
    .withIndex("by_token_hash", (q) => q.eq("tokenHash", hash))
    .unique();
  return isTokenLive(found, Date.now()) ? found : null;
}

/**
 * What a reset / invite / confirmation page needs to render: whether the
 * link still works, what it is for, and which account. The email is shown
 * only to the holder of the link, who already received it at that address.
 */
export const tokenInfo = query({
  args: { token: v.string() },
  returns: v.union(
    v.null(),
    v.object({
      purpose: v.string(),
      email: v.string(),
      companySlug: v.union(v.string(), v.null()),
      companyName: v.union(v.string(), v.null()),
      expiresAt: v.number(),
    }),
  ),
  handler: async (ctx, args) => {
    const row = await liveRow(ctx, args.token);
    if (!row) return null;
    const company = row.tenantId ? await ctx.db.get(row.tenantId) : null;
    return {
      purpose: row.purpose,
      email: row.email,
      companySlug: company?.slug ?? null,
      companyName: company ? company.brandName?.trim() || company.name : null,
      expiresAt: row.expiresAt,
    };
  },
});

/** Confirmation link landing. The token alone is the proof; no session needed. */
export const verifyEmail = mutation({
  args: { token: v.string() },
  returns: v.object({ ok: v.boolean(), companySlug: v.union(v.string(), v.null()) }),
  handler: async (ctx, args) => {
    const row = await liveRow(ctx, args.token);
    if (!row || row.purpose !== "company_email_verify" || !row.userId) {
      return { ok: false, companySlug: null };
    }
    const now = Date.now();
    await ctx.db.patch(row._id, { usedAt: now });
    const cred = await ctx.db
      .query("companyCredentials")
      .withIndex("by_user", (q) => q.eq("userId", row.userId as Id<"users">))
      .unique();
    const company = row.tenantId ? await ctx.db.get(row.tenantId) : null;
    if (!cred || cred.disabledAt || cred.email !== row.email) {
      return { ok: false, companySlug: company?.slug ?? null };
    }
    await ctx.db.patch(cred._id, { emailVerifiedAt: now, updatedAt: now });
    await writeAudit(ctx, {
      tenantId: cred.tenantId,
      actorUserId: cred.userId,
      action: "auth.email_verified",
      entityTable: "users",
      entityId: cred.userId,
    });
    return { ok: true, companySlug: company?.slug ?? null };
  },
});

/** Signed-in password user: email me a confirmation link. */
export const requestEmailVerification = mutation({
  args: {},
  returns: v.object({ sent: v.boolean(), email: v.union(v.string(), v.null()) }),
  handler: async (ctx) => {
    const actor = await requireActor(ctx);
    if (!passwordSignInEnabled(actor.company)) {
      throw itamError("BAD_REQUEST", "Your email is managed by Microsoft for this company.");
    }
    const cred = await ctx.db
      .query("companyCredentials")
      .withIndex("by_user", (q) => q.eq("userId", actor.user._id))
      .unique();
    if (!cred || cred.disabledAt) {
      throw itamError("BAD_REQUEST", "Password sign-in is not set up for your account.");
    }
    if (cred.emailVerifiedAt) {
      return { sent: false, email: cred.email };
    }
    if (!emailReady()) {
      throw itamError("MISCONFIGURED", "Email is not set up on this deployment yet.");
    }
    const recent = await ctx.db
      .query("emailTokens")
      .withIndex("by_user_and_purpose", (q) => q.eq("userId", actor.user._id).eq("purpose", "company_email_verify"))
      .order("desc")
      .take(5);
    const now = Date.now();
    if (recent.some((row) => now - row.createdAt < 60_000)) {
      throw itamError("BAD_REQUEST", "A confirmation email was just sent. Wait a minute before asking again.");
    }
    await issueEmailToken(ctx, {
      purpose: "company_email_verify",
      email: cred.email,
      tenantId: actor.company._id,
      userId: actor.user._id,
    });
    return { sent: true, email: cred.email };
  },
});

/** Daily cleanup: drop links that expired over a week ago, and old log rows. */
export const pruneTokens = internalMutation({
  args: {},
  handler: async (ctx) => {
    const cutoff = Date.now() - 7 * 24 * 60 * 60 * 1000;
    const tokens = await ctx.db
      .query("emailTokens")
      .withIndex("by_expires", (q) => q.lt("expiresAt", cutoff))
      .take(500);
    for (const row of tokens) await ctx.db.delete(row._id);
    const logCutoff = Date.now() - 90 * 24 * 60 * 60 * 1000;
    const logs = await ctx.db
      .query("emailLog")
      .withIndex("by_created", (q) => q.lt("createdAt", logCutoff))
      .take(500);
    for (const row of logs) await ctx.db.delete(row._id);
    if (tokens.length === 500 || logs.length === 500) await ctx.scheduler.runAfter(0, internal.emails.pruneTokens, {});
    return { tokens: tokens.length, logs: logs.length };
  },
});

/* -------------------------------- unsubscribe -------------------------------- */

/** The person and company an unsubscribe token names, or null for a bad or stale link. */
async function unsubscribeTarget(ctx: Reader, token: string) {
  const parsed = await readUnsubscribeToken(token);
  if (!parsed) return null;
  const userId = ctx.db.normalizeId("users", parsed.userId);
  const user = userId ? await ctx.db.get(userId) : null;
  if (!user || user.isArchived) return null;
  const company = await ctx.db.get(user.tenantId);
  if (!company) return null;
  return { user, company, list: parsed.list };
}

function maskEmail(email: string | undefined) {
  if (!email?.includes("@")) return null;
  const [local, domain] = email.split("@");
  return `${local.slice(0, 1)}${"•".repeat(Math.max(1, Math.min(local.length - 1, 6)))}@${domain}`;
}

const unsubscribeList = v.union(v.literal("alerts"), v.literal("digest"), v.literal("billing"));

/** What the `/unsubscribe` page shows. No sign-in: the signed link is the proof. */
export const unsubscribeInfo = query({
  args: { token: v.string() },
  returns: v.union(
    v.object({ ok: v.literal(false) }),
    v.object({
      ok: v.literal(true),
      list: unsubscribeList,
      label: v.string(),
      companyName: v.string(),
      companySlug: v.string(),
      email: v.union(v.string(), v.null()),
      subscribed: v.boolean(),
    }),
  ),
  handler: async (ctx, args) => {
    const target = await unsubscribeTarget(ctx, args.token);
    if (!target) return { ok: false as const };
    return {
      ok: true as const,
      list: target.list,
      label: UNSUBSCRIBE_LABEL[target.list],
      companyName: target.company.brandName?.trim() || target.company.name,
      companySlug: target.company.slug,
      email: maskEmail(target.user.email),
      subscribed: await listSubscribed(ctx, target.company._id, target.user._id, target.list),
    };
  },
});

/** Unsubscribe (or undo it) from the `/unsubscribe` page. */
export const setSubscription = mutation({
  args: { token: v.string(), subscribed: v.boolean() },
  returns: v.object({ ok: v.boolean(), subscribed: v.boolean() }),
  handler: async (ctx, args) => {
    const target = await unsubscribeTarget(ctx, args.token);
    if (!target) return { ok: false, subscribed: false };
    await setListSubscribed(ctx, target.company._id, target.user._id, target.list, args.subscribed);
    return { ok: true, subscribed: args.subscribed };
  },
});

/** RFC 8058 one-click unsubscribe from the mail client (`/email/unsubscribe`). */
export const unsubscribeOneClick = internalMutation({
  args: { token: v.string() },
  returns: v.boolean(),
  handler: async (ctx, args) => {
    const target = await unsubscribeTarget(ctx, args.token);
    if (!target) return false;
    await setListSubscribed(ctx, target.company._id, target.user._id, target.list, false);
    return true;
  },
});

/** A browser that opens the one-click URL with GET is sent to the company's confirm page. */
export const unsubscribePageUrl = internalQuery({
  args: { token: v.string() },
  returns: v.union(v.string(), v.null()),
  handler: async (ctx, args) => {
    const target = await unsubscribeTarget(ctx, args.token);
    if (!target) return null;
    const base = await baseUrlFor(ctx, target.company);
    return base ? `${base}/unsubscribe?token=${encodeURIComponent(args.token)}` : null;
  },
});

