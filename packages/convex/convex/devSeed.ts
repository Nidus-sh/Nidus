/**
 * Local preview demo data. Fills the localhost preview company with a lived-in
 * catalog: people, locations, assets with custody history, stock with
 * movements, tickets, discovery candidates, notifications, and activity.
 *
 * Runs only when the local dev bypass is on (ITAM_LOCAL_DEV_BYPASS and a
 * localhost SITE_URL), and only once per company (it refuses when the company
 * already has assets).
 *
 * A normal password company for dev (no "Continue as local admin"):
 *
 *   pnpm exec convex run devSeed:createDevCompany '{"name":"Acme Demo","slug":"acme","ownerName":"…","ownerEmail":"…"}'
 *   pnpm exec convex run devSeed:run '{"slug":"acme"}'
 *
 * createDevCompany prints the owner's temporary password once; the owner must
 * change it at first sign-in. Without a slug, `run` seeds the local preview
 * company after a local admin sign-in.
 */
import { LOCAL_DEV_ADMIN_EMAIL, LOCAL_PREVIEW_SLUG } from "@itam/shared";
import { v } from "convex/values";
import { internalAction, internalMutation } from "./_generated/server";
import { localDevBypassEnabled } from "./lib/localDevBypass";
import { hashPassword } from "./lib/password";
import { provisionCompany } from "./lib/provisionCompany";
import { generateTemporaryPassword } from "./lib/tempPassword";
import { signupPolicy } from "./lib/tenets";
import { purgeAuthUser } from "./lib/authCleanup";
import { releaseSlug } from "./tenantLifecycle";
import { seedCompanyData, seedIdentities } from "./lib/demoSeed";
import { internal } from "./_generated/api";

/**
 * Dev only: a password company with an Admin owner, the same way the operator
 * console provisions one (temporary password, must change at first sign-in).
 * The plaintext is generated here, hashed before the mutation, and returned once.
 */
export const createDevCompany = internalAction({
  args: { name: v.string(), slug: v.string(), ownerName: v.string(), ownerEmail: v.string() },
  handler: async (ctx, args): Promise<{ slug: string; ownerEmail: string; temporaryPassword: string }> => {
    if (!localDevBypassEnabled()) {
      throw new Error("createDevCompany only runs on a dev deployment (ITAM_LOCAL_DEV_BYPASS and a localhost SITE_URL).");
    }
    const temporaryPassword = generateTemporaryPassword();
    const created: { slug: string; ownerEmail: string } = await ctx.runMutation(internal.devSeed.createDevCompanyWithHash, {
      ...args,
      ownerPasswordHash: await hashPassword(temporaryPassword),
    });
    return { ...created, temporaryPassword };
  },
});

/**
 * Dev only: permanently deletes a company the same way the operator console
 * does (archive, release the subdomain, then `tenantLifecycle.deleteBatch` a
 * batch at a time), without an operator session. `confirmSlug` must repeat
 * the slug.
 *
 *   pnpm exec convex run devSeed:deleteDevCompany '{"slug":"demo","confirmSlug":"demo"}'
 */
export const deleteDevCompany = internalMutation({
  args: { slug: v.string(), confirmSlug: v.string() },
  handler: async (ctx, args) => {
    if (!localDevBypassEnabled()) {
      throw new Error("deleteDevCompany only runs on a dev deployment (ITAM_LOCAL_DEV_BYPASS and a localhost SITE_URL).");
    }
    const slug = args.slug.trim().toLowerCase();
    if (args.confirmSlug.trim().toLowerCase() !== slug) throw new Error(`Type "${slug}" again as confirmSlug.`);
    const company = await ctx.db
      .query("tenants")
      .withIndex("by_slug", (q) => q.eq("slug", slug))
      .unique();
    if (!company) throw new Error(`No company "${slug}".`);
    const now = Date.now();
    if (company.status !== "archived") {
      await ctx.db.patch(company._id, { status: "archived", archivedAt: now, archivedFromStatus: company.status, updatedAt: now });
    }
    await releaseSlug(ctx, { ...company, status: "archived" }, now);
    await ctx.db.patch(company._id, { deletionStartedAt: company.deletionStartedAt ?? now, deletionDeletedRows: company.deletionDeletedRows ?? 0, updatedAt: now });
    await ctx.scheduler.runAfter(0, internal.tenantLifecycle.deleteBatch, { tenantId: company._id });
    return { started: true, slug, name: company.name };
  },
});

export const createDevCompanyWithHash = internalMutation({
  args: { name: v.string(), slug: v.string(), ownerName: v.string(), ownerEmail: v.string(), ownerPasswordHash: v.string() },
  handler: async (ctx, args) => {
    if (!localDevBypassEnabled()) throw new Error("createDevCompany only runs on a dev deployment.");
    const policy = await signupPolicy(ctx);
    const created = await provisionCompany(
      ctx,
      {
        name: args.name,
        slug: args.slug,
        ssoAddonEnabled: false,
        ownerPasswordHash: args.ownerPasswordHash,
        mustChangePassword: true,
        primaryContactName: args.ownerName,
        primaryContactEmail: args.ownerEmail,
        // No billing: dev companies are legacy (unlimited), as the old "internal" label was.
      },
      { apexDomain: policy.apexDomain },
    );
    if (!created.ownerUserId) throw new Error("The owner sign-in was not created.");
    return { slug: created.slug, ownerEmail: args.ownerEmail.trim().toLowerCase() };
  },
});

export const run = internalMutation({
  args: { force: v.optional(v.boolean()), slug: v.optional(v.string()) },
  handler: async (ctx, args) => {
    if (!localDevBypassEnabled()) {
      throw new Error("devSeed only runs with ITAM_LOCAL_DEV_BYPASS=true and a localhost SITE_URL.");
    }
    const slug = args.slug?.trim().toLowerCase() || LOCAL_PREVIEW_SLUG;
    const company = await ctx.db
      .query("tenants")
      .withIndex("by_slug", (q) => q.eq("slug", slug))
      .unique();
    if (!company) {
      throw new Error(slug === LOCAL_PREVIEW_SLUG
        ? "No local preview company yet. Sign in once with 'Continue as local admin', then rerun."
        : `No company "${slug}". Run devSeed:createDevCompany first.`);
    }
    const tenantId = company._id;
    const existingAsset = await ctx.db
      .query("assets")
      .withIndex("by_company_and_archived", (q) => q.eq("tenantId", tenantId))
      .first();
    if (existingAsset && !args.force) {
      throw new Error("The preview company already has assets. Pass {\"force\": true} to add another batch anyway.");
    }
    const admin = (
      await ctx.db
        .query("users")
        .withIndex("by_tenant", (q) => q.eq("tenantId", tenantId))
        .collect()
    ).find((user) => (company.ownerUserId ? user._id === company.ownerUserId : user.email?.toLowerCase() === LOCAL_DEV_ADMIN_EMAIL));
    if (!admin) {
      throw new Error("Admin user not found in the company.");
    }

    return await seedCompanyData(ctx, tenantId, admin, { directory: "sync" });
  },
});

/**
 * One-off for a company seeded before people came from the fake directory:
 * moves each seeded account onto a fake-directory identity, renames assets
 * named after their old holder, and removes the stale directory rows. Run
 * directory:syncAll afterwards to link and refresh them.
 */
export const adoptFakeDirectory = internalMutation({
  args: {},
  handler: async (ctx) => {
    if (!localDevBypassEnabled()) throw new Error("devSeed only runs with the local dev bypass.");
    const company = await ctx.db
      .query("tenants")
      .withIndex("by_slug", (q) => q.eq("slug", LOCAL_PREVIEW_SLUG))
      .unique();
    if (!company) throw new Error("No local preview company.");
    const tenantId = company._id;
    const users = (
      await ctx.db
        .query("users")
        .withIndex("by_tenant", (q) => q.eq("tenantId", tenantId))
        .collect()
    )
      .filter((user) => user.betterAuthUserId.startsWith("seed:"))
      .sort((a, b) => a._creationTime - b._creationTime);
    const identities = seedIdentities(users.length);
    const code = (name: string) => {
      const [first = "", last = ""] = name.split(" ");
      return `${first.toUpperCase()}${last.charAt(0).toUpperCase()}`;
    };
    let moved = 0;
    let renamed = 0;
    for (const [index, user] of users.entries()) {
      const identity = identities[index];
      if (!identity || user.entraObjectId === identity.id) continue;
      const oldCode = code(user.displayName);
      const newCode = code(identity.displayName);
      await ctx.db.patch(user._id, {
        betterAuthUserId: `seed:${identity.id}`,
        entraObjectId: identity.id,
        email: identity.mail,
        displayName: identity.displayName,
        userPrincipalName: identity.userPrincipalName,
        department: identity.department,
        jobTitle: identity.jobTitle,
        updatedAt: Date.now(),
      });
      moved += 1;
      const held = await ctx.db
        .query("assets")
        .withIndex("by_company_and_assignee", (q) => q.eq("tenantId", tenantId).eq("assigneeId", user._id))
        .collect();
      for (const asset of held) {
        if (!asset.name.endsWith(`-${oldCode}`)) continue;
        const name = asset.name.slice(0, -oldCode.length) + newCode;
        await ctx.db.patch(asset._id, { name, searchText: asset.searchText.replace(asset.name, name) });
        renamed += 1;
      }
    }
    let removed = 0;
    const rows = await ctx.db
      .query("directoryPeople")
      .withIndex("by_tenant", (q) => q.eq("tenantId", tenantId))
      .collect();
    for (const row of rows) {
      if (row.entraObjectId.startsWith("00000000-0000-4000-8000-") || row.entraObjectId.startsWith("00000000-0000-4000-9000-")) {
        await ctx.db.delete(row._id);
        removed += 1;
      }
    }
    return { moved, renamed, removed };
  },
});

/**
 * Dev only: permanently delete the `local-preview` company (and its users,
 * Better Auth accounts and data) with the same scheduled batches as an
 * operator delete. The operator console refuses this company, so it lives here.
 */
export const deleteLocalPreview = internalMutation({
  args: {},
  handler: async (ctx) => {
    if (!localDevBypassEnabled()) throw new Error("deleteLocalPreview only runs on a dev deployment.");
    const company = await ctx.db
      .query("tenants")
      .withIndex("by_slug", (q) => q.eq("slug", LOCAL_PREVIEW_SLUG))
      .unique();
    if (!company) return { started: false, reason: "No local preview company." };
    const now = Date.now();
    await ctx.db.patch(company._id, {
      status: "archived",
      deletionStartedAt: company.deletionStartedAt ?? now,
      deletionDeletedRows: company.deletionDeletedRows ?? 0,
      updatedAt: now,
    });
    await ctx.scheduler.runAfter(0, internal.tenantLifecycle.deleteBatch, { tenantId: company._id });
    return { started: true, tenantId: company._id };
  },
});

/**
 * Dev only: remove the retired fixed local operator
 * (`local-operator@nidus.localhost`), its passkeys and email tokens, and its
 * Better Auth sign-in. Audit rows keep their operator id as history.
 */
export const deleteLocalOperator = internalMutation({
  args: {},
  handler: async (ctx) => {
    if (!localDevBypassEnabled()) throw new Error("deleteLocalOperator only runs on a dev deployment.");
    const email = "local-operator@nidus.localhost";
    const operator = (await ctx.db.query("platformOperators").collect()).find((row) => row.email === email);
    if (!operator) return { deleted: false, reason: "No local operator." };
    for (const passkey of await ctx.db.query("platformPasskeys").withIndex("by_operator", (q) => q.eq("operatorId", operator._id)).collect()) {
      await ctx.db.delete(passkey._id);
    }
    for (const token of await ctx.db.query("emailTokens").withIndex("by_operator_and_purpose", (q) => q.eq("operatorId", operator._id)).collect()) {
      await ctx.db.delete(token._id);
    }
    const authPurged = operator.betterAuthUserId ? await purgeAuthUser(ctx, operator.betterAuthUserId) : true;
    await ctx.db.delete(operator._id);
    return { deleted: true, authPurged };
  },
});
