/**
 * Self-service company signup (#99).
 *
 * 1. `/start` checks the subdomain as you type (`check`) and posts the form
 *    to `/api/auth/signup/request` (lib/signupPlugin.ts). The plugin hashes
 *    the password and calls `request`, which checks everything again,
 *    applies the rate limits, stores a `signupRequests` row and schedules
 *    `deliver` to email a confirmation link. No company exists yet.
 * 2. The link opens `/start/confirm`, which posts the token to
 *    `/api/auth/signup/confirm`. `confirm` creates the company, its owner
 *    (email already confirmed) and its billing row, and the plugin signs the
 *    owner in. The page then sends them to `{slug}.nidus.sh`.
 *
 * Plans: the default is a 14-day Business trial with no card. Free starts on
 * Free. A paid pick also starts on Free and lands on Stripe Checkout; the
 * webhook applies the plan when Stripe confirms it.
 *
 * Abuse: per-IP (only when the request came through the web Worker), per
 * email and overall limits; reserved subdomains; throwaway inbox domains;
 * and nothing is reserved until the email is confirmed.
 */
import {
  checkSignupSlug,
  isDisposableEmail,
  plausibleSignupEmail,
  SIGNUP_LINK_TTL_MS,
  signupBilling,
  signupLandingPath,
  type SignupPlanChoice,
} from "@itam/shared";
import { v } from "convex/values";
import { internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import { internalAction, internalMutation, query, type MutationCtx, type QueryCtx } from "./_generated/server";
import { writeAudit } from "./lib/audit";
import { companyBySlug } from "./lib/company";
import { NIDUS_BRAND, signupConfirmEmail } from "./lib/email/templates";
import { sendEmail } from "./lib/email/send";
import { apexUrl, hashEmailToken, newEmailToken } from "./lib/email/tokens";
import { isStoredPasswordHash } from "./lib/password";
import { provisionCompany } from "./lib/provisionCompany";
import { consumeRateLimits, type RateLimit } from "./lib/rateLimit";
import { publicCompanyUrl, signupPolicy } from "./lib/tenets";

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;
/** Confirmed or expired requests are kept this long for support, then pruned. */
const KEEP_MS = 7 * DAY;

export const signupPlanArg = v.union(
  v.object({ kind: v.literal("trial") }),
  v.object({ kind: v.literal("free") }),
  v.object({
    kind: v.literal("paid"),
    plan: v.union(v.literal("starter"), v.literal("team"), v.literal("business")),
    interval: v.union(v.literal("month"), v.literal("year")),
  }),
);

export function signupLimits(email: string, clientIp: string | null): RateLimit[] {
  const busy = "Too many signups from here. Try again later.";
  return [
    ...(clientIp
      ? [
          { key: `signup:ip:${clientIp}`, windowMs: HOUR, max: 5, message: busy },
          { key: `signup:ip-day:${clientIp}`, windowMs: DAY, max: 20, message: busy },
        ]
      : []),
    { key: `signup:email:${email}`, windowMs: HOUR, max: 3, message: "We already sent a few links to that address. Check your inbox, or try again in an hour." },
    { key: `signup:email-day:${email}`, windowMs: DAY, max: 8, message: "We already sent a few links to that address. Check your inbox, or try again tomorrow." },
    { key: "signup:all", windowMs: HOUR, max: 300, message: "Signup is busy right now. Try again in a few minutes." },
  ];
}

type SlugStatus = "available" | "taken" | "reserved" | "invalid";

async function slugStatus(ctx: QueryCtx | MutationCtx, value: string): Promise<{ status: SlugStatus; slug: string; message: string }> {
  const checked = checkSignupSlug(value);
  if (!checked.ok) return { status: checked.reason, slug: value.trim().toLowerCase(), message: checked.message };
  if (await companyBySlug(ctx, checked.slug)) {
    return { status: "taken", slug: checked.slug, message: "That subdomain is taken." };
  }
  return { status: "available", slug: checked.slug, message: "Available." };
}

/** `/start`'s live subdomain check. Public: whether a subdomain is taken is visible from DNS anyway. */
export const check = query({
  args: { slug: v.string() },
  returns: v.object({
    status: v.union(v.literal("available"), v.literal("taken"), v.literal("reserved"), v.literal("invalid")),
    message: v.string(),
    url: v.union(v.string(), v.null()),
    signupEnabled: v.boolean(),
  }),
  handler: async (ctx, args) => {
    const policy = await signupPolicy(ctx);
    const result = await slugStatus(ctx, args.slug.slice(0, 80));
    return {
      status: result.status,
      message: result.message,
      url: result.status === "available" ? publicCompanyUrl(result.slug, policy.apexDomain) : null,
      signupEnabled: policy.enabled,
    };
  },
});

type RequestResult =
  | { status: "sent"; email: string }
  | { status: "limited"; message: string; retryAt: number }
  | { status: "invalid"; field: "name" | "slug" | "ownerName" | "email" | "plan" | "closed"; message: string };

/** The server half of `/api/auth/signup/request`. Never throws for bad input; it says what to fix. */
export const request = internalMutation({
  args: {
    name: v.string(),
    slug: v.string(),
    ownerName: v.string(),
    email: v.string(),
    passwordHash: v.string(),
    plan: signupPlanArg,
    clientIp: v.optional(v.string()),
    /** The iOS/Mac app (#100): its link opens the app, and it always starts the trial. */
    client: v.optional(v.literal("ios")),
  },
  handler: async (ctx, args): Promise<RequestResult> => {
    const policy = await signupPolicy(ctx);
    if (!policy.enabled) {
      return { status: "invalid", field: "closed", message: "Signup is closed right now. Contact Nidus and we will set up your company." };
    }
    const name = args.name.trim();
    if (name.length < 2 || name.length > 80) return { status: "invalid", field: "name", message: "Company name must be 2–80 characters." };
    const ownerName = args.ownerName.trim();
    if (ownerName.length < 2 || ownerName.length > 80) return { status: "invalid", field: "ownerName", message: "Your name must be 2–80 characters." };
    const email = args.email.trim().toLowerCase();
    if (!plausibleSignupEmail(email)) return { status: "invalid", field: "email", message: "Enter a valid work email." };
    if (isDisposableEmail(email)) {
      return { status: "invalid", field: "email", message: "Use your work email. Temporary inboxes cannot create a company." };
    }
    const slug = await slugStatus(ctx, args.slug);
    if (slug.status !== "available") return { status: "invalid", field: "slug", message: slug.message };
    if (!isStoredPasswordHash(args.passwordHash)) throw new Error("signup.request needs a stored password hash");
    // The app sells plans through the App Store after signup, so it never starts on a Stripe pick.
    if (args.client === "ios" && args.plan.kind !== "trial") {
      return { status: "invalid", field: "plan", message: "The app starts every company on the 14-day Business trial." };
    }

    const now = Date.now();
    const limited = await consumeRateLimits(ctx, signupLimits(email, args.clientIp ?? null), 1, now);
    if (!limited.ok) return { status: "limited", message: limited.message, retryAt: limited.retryAt };

    // Only the newest link for an address works.
    for (const row of await ctx.db.query("signupRequests").withIndex("by_email", (q) => q.eq("email", email)).take(50)) {
      if (!row.usedAt && !row.revokedAt && row.expiresAt > now) await ctx.db.patch(row._id, { revokedAt: now });
    }
    const requestId = await ctx.db.insert("signupRequests", {
      tokenHash: "",
      name,
      slug: slug.slug,
      ownerName,
      email,
      passwordHash: args.passwordHash,
      plan: args.plan,
      ...(args.client ? { client: args.client } : {}),
      expiresAt: now + SIGNUP_LINK_TTL_MS,
      createdAt: now,
    });
    await ctx.scheduler.runAfter(0, internal.signup.deliver, { requestId });
    return { status: "sent", email };
  },
});

export const attachToken = internalMutation({
  args: { requestId: v.id("signupRequests"), tokenHash: v.string() },
  handler: async (ctx, args) => {
    const row = await ctx.db.get(args.requestId);
    const now = Date.now();
    if (!row || row.tokenHash || row.usedAt || row.revokedAt || row.expiresAt <= now) return null;
    await ctx.db.patch(row._id, { tokenHash: args.tokenHash });
    const policy = await signupPolicy(ctx);
    return {
      email: row.email,
      name: row.name,
      trial: row.plan.kind === "trial",
      ttlMs: row.expiresAt - row.createdAt,
      base: apexUrl(policy.apexDomain),
      companyUrl: publicCompanyUrl(row.slug, policy.apexDomain),
      app: row.client === "ios",
    };
  },
});

/** Makes the token in memory, stores only its hash, and emails the link. */
export const deliver = internalAction({
  args: { requestId: v.id("signupRequests") },
  handler: async (ctx, args): Promise<{ status: string }> => {
    const token = newEmailToken();
    const context = await ctx.runMutation(internal.signup.attachToken, { requestId: args.requestId, tokenHash: await hashEmailToken(token) });
    if (!context) return { status: "gone" };
    // `app=1` is the Universal Link the iOS app claims (apple-app-site-association); without the app it is the web page.
    const link = `${context.base}/start/confirm?token=${encodeURIComponent(token)}${context.app ? "&app=1" : ""}`;
    const rendered = signupConfirmEmail(NIDUS_BRAND, {
      link,
      ttlMs: context.ttlMs,
      companyName: context.name,
      companyUrl: context.companyUrl,
      trial: context.trial,
    });
    const result = await sendEmail({
      to: context.email,
      ...rendered,
      category: "signup_confirm",
      idempotencyKey: `signup:${args.requestId}`,
      devLink: link,
    });
    await ctx.runMutation(internal.emails.logEmail, { category: "signup_confirm", to: context.email, result });
    return { status: result.status };
  },
});

export type ConfirmResult =
  | {
      status: "ok";
      slug: string;
      landing: string;
      plan: SignupPlanChoice;
      userId: Id<"users">;
      betterAuthUserId: string;
      displayName: string;
    }
  | { status: "used"; slug: string | null }
  | { status: "invalid" | "expired" | "closed" | "taken"; message: string };

/**
 * The server half of `/api/auth/signup/confirm`: uses the link and creates
 * the company. The subdomain is checked again, since it was not reserved
 * while the email was on its way.
 */
export const confirm = internalMutation({
  args: { tokenHash: v.string() },
  handler: async (ctx, args): Promise<ConfirmResult> => {
    if (!args.tokenHash) return { status: "invalid", message: "That link is not valid. Start again to get a new one." };
    const row = await ctx.db.query("signupRequests").withIndex("by_token_hash", (q) => q.eq("tokenHash", args.tokenHash)).unique();
    if (!row) return { status: "invalid", message: "That link is not valid. Start again to get a new one." };
    if (row.usedAt) {
      const company = row.tenantId ? await ctx.db.get(row.tenantId) : null;
      return { status: "used", slug: company && company.status === "active" ? company.slug : null };
    }
    const now = Date.now();
    if (row.revokedAt) return { status: "expired", message: "A newer link was sent to this address. Use the latest email, or start again." };
    if (row.expiresAt <= now) return { status: "expired", message: "That link has expired. Start again to get a new one." };
    const policy = await signupPolicy(ctx);
    if (!policy.enabled) return { status: "closed", message: "Signup is closed right now. Contact Nidus and we will set up your company." };
    const slug = await slugStatus(ctx, row.slug);
    if (slug.status !== "available") {
      await ctx.db.patch(row._id, { revokedAt: now });
      return { status: "taken", message: `Someone took ${row.slug} while your email was on its way. Start again and pick another subdomain.` };
    }

    const plan = row.plan as SignupPlanChoice;
    const created = await provisionCompany(
      ctx,
      {
        name: row.name,
        slug: slug.slug,
        ssoAddonEnabled: false,
        ownerPasswordHash: row.passwordHash,
        primaryContactName: row.ownerName,
        primaryContactEmail: row.email,
        billing: signupBilling(plan, now),
        selfSignup: true,
      },
      { apexDomain: policy.apexDomain },
    );
    await ctx.db.patch(row._id, { usedAt: now, tenantId: created.companyId, passwordHash: "" });
    const owner = created.ownerUserId ? await ctx.db.get(created.ownerUserId) : null;
    if (!owner) throw new Error("signup.confirm created no owner");
    await writeAudit(ctx, {
      tenantId: created.companyId,
      actorUserId: owner._id,
      action: "tenant.self_signup",
      entityTable: "tenants",
      entityId: created.companyId,
      afterJson: JSON.stringify({ plan }),
    });
    return {
      status: "ok",
      slug: created.slug,
      landing: signupLandingPath(plan),
      plan,
      userId: owner._id,
      betterAuthUserId: owner.betterAuthUserId,
      displayName: owner.displayName,
    };
  },
});

/** Daily: drops requests older than a week. */
export const pruneRequests = internalMutation({
  args: {},
  handler: async (ctx) => {
    const rows: Doc<"signupRequests">[] = await ctx.db
      .query("signupRequests")
      .withIndex("by_created", (q) => q.lt("createdAt", Date.now() - KEEP_MS))
      .take(500);
    for (const row of rows) await ctx.db.delete(row._id);
    if (rows.length === 500) await ctx.scheduler.runAfter(0, internal.signup.pruneRequests, {});
    return { removed: rows.length };
  },
});
