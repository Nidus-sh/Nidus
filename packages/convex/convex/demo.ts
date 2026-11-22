/**
 * The public demo company (`demo.nidus.sh`). The marketing site's "Try the
 * demo" button opens `/demo`, which calls `/api/auth/demo/sign-in`
 * (lib/demoSignInPlugin.ts) and lands the visitor in this company, signed in
 * as one shared demo user. No password, no email.
 *
 * - Same data as dev's `acme`: lib/demoSeed.ts, the acme branding and
 *   every module switched on, and the invoice PDFs from devSeedInvoices. People are at
 *   DEMO_EMAIL_DOMAIN instead of contoso.example, and mail to it is never
 *   sent (lib/email/send.ts).
 * - The demo user holds the Manager role: everything except Admin, so no
 *   integrations, users, billing, API keys, webhooks or AI keys.
 * - `reset` runs nightly (crons.ts): the company is deleted the normal way and
 *   a fresh copy is made, so whatever visitors changed is gone by morning.
 *
 * First time on a deployment (prod included), once:
 *
 *   pnpm exec convex run demo:provision            # dev
 *   pnpm exec convex run --prod demo:provision     # prod
 *
 * Until then the cron and the sign-in do nothing.
 *
 * App Review: Apple needs an email and password to sign in with. When Convex
 * env `DEMO_REVIEW_PASSWORD` is set (8+ characters), every rebuild also makes
 * a second Manager, `apple@nidus.sh`, with that password. Company
 * `demo`, so it sees the same data. Run `demo:reset` after setting it.
 */
import { COMPANY_FEATURES, DEMO_COMPANY_SLUG, DEMO_EMAIL_DOMAIN } from "@itam/shared";
import { v } from "convex/values";
import { internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import { internalMutation, type MutationCtx, type QueryCtx } from "./_generated/server";
import { writeAudit } from "./lib/audit";
import { isDemoCompany } from "./lib/company";
import { seedCompanyData } from "./lib/demoSeed";
import { hashPassword } from "./lib/password";
import { consumeRateLimits } from "./lib/rateLimit";
import { seedSystemRoles } from "./lib/seed";
import { releaseSlug } from "./tenantLifecycle";

export const DEMO_USER_EMAIL = `demo.user@${DEMO_EMAIL_DOMAIN}`;
const DEMO_USER_NAME = "Demo User";
/** Password sign-in for App Review, only when `DEMO_REVIEW_PASSWORD` is set. */
export const DEMO_REVIEW_EMAIL = "apple@nidus.sh";
const DEMO_REVIEW_MIN_LENGTH = 8;

/** dev `acme` as of 2026-11-14. */
const DEMO_COMPANY = {
  name: "Acme Demo",
  primaryColor: "#ffab01",
  accentColor: "#ff6a00",
  timeZone: "America/New_York",
  /** Every module, so visitors can try them all (acme itself has only projects and mileage). */
  modules: COMPANY_FEATURES,
};

const HOUR = 60 * 60 * 1000;

export async function demoCompany(ctx: QueryCtx | MutationCtx) {
  const company = await ctx.db
    .query("tenants")
    .withIndex("by_slug", (q) => q.eq("slug", DEMO_COMPANY_SLUG))
    .unique();
  return company && company.status === "active" ? company : null;
}

/** The company row, the demo user (Manager) and every module. Data comes after, in `seed`. */
async function createDemoCompany(ctx: MutationCtx, now: number) {
  const tenantId = await ctx.db.insert("tenants", {
    slug: DEMO_COMPANY_SLUG,
    name: DEMO_COMPANY.name,
    brandName: DEMO_COMPANY.name,
    status: "active",
    ssoAddonEnabled: false,
    primaryColor: DEMO_COMPANY.primaryColor,
    accentColor: DEMO_COMPANY.accentColor,
    timeZone: DEMO_COMPANY.timeZone,
    createdAt: now,
    updatedAt: now,
  });
  await seedSystemRoles(ctx);
  const manager = await ctx.db.query("roles").withIndex("by_key", (q) => q.eq("key", "manager")).unique();
  if (!manager) throw new Error("The Manager role is missing. Run authz:reseedRoles.");
  const userId = await ctx.db.insert("users", {
    tenantId,
    // Bound to a Better Auth user at the first demo sign-in.
    betterAuthUserId: `pending:${tenantId}:demo`,
    email: DEMO_USER_EMAIL,
    displayName: DEMO_USER_NAME,
    jobTitle: "IT Manager",
    department: "Information Technology",
    lifecycle: "active",
    accountEnabled: true,
    isArchived: false,
    lastMembershipSyncAt: now,
    createdAt: now,
    updatedAt: now,
  });
  await ctx.db.insert("userRoleGrants", {
    tenantId,
    userId,
    roleId: manager._id,
    source: "signup_bootstrap",
    locationScope: "all",
    grantedAt: now,
  });
  await createReviewUser(ctx, tenantId, manager._id, now);
  await ctx.db.insert("companyModules", {
    tenantId,
    enabled: [...DEMO_COMPANY.modules],
    distanceUnit: "mi",
    entriesNeedProject: false,
    updatedAt: now,
  });
  await writeAudit(ctx, {
    tenantId,
    action: "tenant.provisioned",
    entityTable: "tenants",
    entityId: tenantId,
    afterJson: JSON.stringify({ slug: DEMO_COMPANY_SLUG, name: DEMO_COMPANY.name, demo: true }),
  });
  await ctx.scheduler.runAfter(0, internal.demo.seed, { tenantId });
  return tenantId;
}

/** The App Review user (Manager, email and password). Skipped when `DEMO_REVIEW_PASSWORD` is unset or short. */
async function createReviewUser(ctx: MutationCtx, tenantId: Id<"tenants">, roleId: Id<"roles">, now: number) {
  const password = process.env.DEMO_REVIEW_PASSWORD ?? "";
  if (password.length < DEMO_REVIEW_MIN_LENGTH) return null;
  const userId = await ctx.db.insert("users", {
    tenantId,
    betterAuthUserId: `pending:${tenantId}:review`,
    email: DEMO_REVIEW_EMAIL,
    displayName: "App Review",
    jobTitle: "IT Manager",
    department: "Information Technology",
    lifecycle: "active",
    accountEnabled: true,
    isArchived: false,
    lastMembershipSyncAt: now,
    createdAt: now,
    updatedAt: now,
  });
  await ctx.db.insert("userRoleGrants", { tenantId, userId, roleId, source: "signup_bootstrap", locationScope: "all", grantedAt: now });
  await ctx.db.insert("companyCredentials", {
    tenantId,
    userId,
    email: DEMO_REVIEW_EMAIL,
    passwordHash: await hashPassword(password),
    passwordSetAt: now,
    createdAt: now,
    updatedAt: now,
  });
  return userId;
}

/** Starts the normal permanent delete (archive, release the subdomain, delete in batches). */
async function retireDemoCompany(ctx: MutationCtx, company: Doc<"tenants">, now: number) {
  if (company.status !== "archived") {
    await ctx.db.patch(company._id, { status: "archived", archivedAt: now, archivedFromStatus: company.status, updatedAt: now });
  }
  await releaseSlug(ctx, { ...company, status: "archived" }, now);
  await ctx.db.patch(company._id, {
    deletionStartedAt: company.deletionStartedAt ?? now,
    deletionDeletedRows: company.deletionDeletedRows ?? 0,
    updatedAt: now,
  });
  await ctx.scheduler.runAfter(0, internal.tenantLifecycle.deleteBatch, { tenantId: company._id });
}

/** Creates the demo company the first time. Refuses when one already exists (use `reset`). */
export const provision = internalMutation({
  args: {},
  handler: async (ctx) => {
    const existing = await ctx.db
      .query("tenants")
      .withIndex("by_slug", (q) => q.eq("slug", DEMO_COMPANY_SLUG))
      .unique();
    if (existing) throw new Error(`A "${DEMO_COMPANY_SLUG}" company already exists. Run demo:reset to start it over.`);
    const tenantId = await createDemoCompany(ctx, Date.now());
    return { tenantId, slug: DEMO_COMPANY_SLUG };
  },
});

/**
 * Nightly: throws the demo away and makes a fresh one. Does nothing on a
 * deployment that never ran `provision`. Visitors signed in at that moment
 * lose their session (the demo user is deleted) and launch the demo again.
 */
export const reset = internalMutation({
  args: {},
  handler: async (ctx) => {
    const existing = await ctx.db
      .query("tenants")
      .withIndex("by_slug", (q) => q.eq("slug", DEMO_COMPANY_SLUG))
      .unique();
    if (!existing) return { reset: false as const };
    const now = Date.now();
    await retireDemoCompany(ctx, existing, now);
    const tenantId = await createDemoCompany(ctx, now);
    return { reset: true as const, tenantId };
  },
});

/** Fills the new demo company, then queues the invoice PDFs. */
export const seed = internalMutation({
  args: { tenantId: v.id("tenants") },
  handler: async (ctx, args) => {
    const company = await ctx.db.get(args.tenantId);
    if (!company || !isDemoCompany(company)) return { seeded: false };
    const user = await demoUser(ctx, company._id);
    if (!user) return { seeded: false };
    const stats = await seedCompanyData(ctx, company._id, user, { directory: "rows", emailDomain: DEMO_EMAIL_DOMAIN });
    await ctx.scheduler.runAfter(0, internal.devSeedInvoices.run, { slug: DEMO_COMPANY_SLUG });
    return { seeded: true, stats };
  },
});

async function demoUser(ctx: QueryCtx | MutationCtx, tenantId: Id<"tenants">) {
  const users = await ctx.db
    .query("users")
    .withIndex("by_tenant", (q) => q.eq("tenantId", tenantId))
    .take(200);
  return users.find((user) => user.email === DEMO_USER_EMAIL && !user.isArchived && user.accountEnabled) ?? null;
}

/**
 * The demo sign-in's server half (lib/demoSignInPlugin.ts). Rate limited per
 * client IP and overall, since anyone can call it.
 */
export const signInMaterial = internalMutation({
  args: { clientIp: v.optional(v.string()) },
  handler: async (ctx, args): Promise<
    | { status: "ok"; userId: Id<"users">; betterAuthUserId: string; displayName: string }
    | { status: "unavailable" | "limited"; message: string }
  > => {
    const company = await demoCompany(ctx);
    const user = company ? await demoUser(ctx, company._id) : null;
    if (!company || !user) return { status: "unavailable", message: "The demo is being reset. Try again in a minute." };
    const limited = await consumeRateLimits(
      ctx,
      [
        ...(args.clientIp
          ? [{ key: `demo-sign-in:ip:${args.clientIp}`, windowMs: HOUR, max: 30, message: "Too many demo launches from here. Try again in an hour." }]
          : []),
        { key: "demo-sign-in:all", windowMs: HOUR, max: 2000, message: "The demo is busy. Try again shortly." },
      ],
      1,
    );
    if (!limited.ok) return { status: "limited", message: limited.message };
    await ctx.db.patch(user._id, { lastSignInAt: Date.now() });
    return {
      status: "ok",
      userId: user._id,
      betterAuthUserId: user.betterAuthUserId,
      displayName: user.displayName,
    };
  },
});
