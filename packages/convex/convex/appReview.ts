/**
 * The App Review company (`appreview`): where Apple's reviewers sign in to the
 * iOS app with an email and password, and can reach everything, Plan & billing
 * and in-app purchase included.
 *
 * - Its own company, not the public demo: the reviewer is the company's Admin,
 *   so billing, users and settings are reachable, and the company has a plan to
 *   change (Business on a one-year trial). The demo's shared user is a Manager
 *   and the demo has no plan.
 * - Same data as the demo (lib/demoSeed.ts), with people at DEMO_EMAIL_DOMAIN so
 *   no mail leaves for them. The reviewer's own address is real (`apple@nidus.sh`).
 * - Password: Convex env `DEMO_REVIEW_PASSWORD` (8+ characters), hashed here and
 *   never in the repo or a function argument.
 * - Not rebuilt nightly, so a review in progress is never cut off. Purchases from
 *   review and TestFlight are sandbox ones (lib/appStore.ts) and lapse on their own.
 *
 * Once per deployment, after setting the password:
 *
 *   pnpm exec convex run --prod appReview:provision
 */
import { COMPANY_FEATURES, DEMO_EMAIL_DOMAIN } from "@itam/shared";
import { v } from "convex/values";
import { internal } from "./_generated/api";
import { internalMutation } from "./_generated/server";
import { companyBySlug } from "./lib/company";
import { seedCompanyData } from "./lib/demoSeed";
import { hashPassword } from "./lib/password";
import { provisionCompany } from "./lib/provisionCompany";
import { signupPolicy } from "./lib/tenets";

export const APP_REVIEW_SLUG = "appreview";
export const APP_REVIEW_EMAIL = "apple@nidus.sh";
const APP_REVIEW_MIN_PASSWORD = 8;
const YEAR = 365 * 24 * 60 * 60 * 1000;

/** Creates the App Review company and its Admin. Refuses when it already exists. */
export const provision = internalMutation({
  args: {},
  handler: async (ctx) => {
    const password = process.env.DEMO_REVIEW_PASSWORD ?? "";
    if (password.length < APP_REVIEW_MIN_PASSWORD) {
      throw new Error(`Set Convex env DEMO_REVIEW_PASSWORD (${APP_REVIEW_MIN_PASSWORD}+ characters) first.`);
    }
    if (await companyBySlug(ctx, APP_REVIEW_SLUG)) {
      throw new Error(`An "${APP_REVIEW_SLUG}" company already exists.`);
    }
    const { apexDomain } = await signupPolicy(ctx);
    const now = Date.now();
    const created = await provisionCompany(
      ctx,
      {
        name: "Nidus App Review",
        slug: APP_REVIEW_SLUG,
        // Hashed here: the 12-character rule for owner passwords applies to people choosing one.
        ownerPasswordHash: await hashPassword(password),
        primaryContactName: "App Review",
        primaryContactEmail: APP_REVIEW_EMAIL,
        primaryColor: "#ffab01",
        accentColor: "#ff6a00",
        billing: { plan: "business", interval: "month", trialEndsAt: now + YEAR },
      },
      { apexDomain },
    );
    await ctx.db.insert("companyModules", {
      tenantId: created.companyId,
      enabled: [...COMPANY_FEATURES],
      distanceUnit: "mi",
      entriesNeedProject: false,
      updatedAt: now,
    });
    await ctx.scheduler.runAfter(0, internal.appReview.seed, { tenantId: created.companyId });
    return { slug: created.slug, url: created.url };
  },
});

/** Fills the new company with the demo's data, owned by the reviewer. */
export const seed = internalMutation({
  args: { tenantId: v.id("tenants") },
  handler: async (ctx, args) => {
    const company = await ctx.db.get(args.tenantId);
    if (!company || company.slug !== APP_REVIEW_SLUG || !company.ownerUserId) return { seeded: false };
    const owner = await ctx.db.get(company.ownerUserId);
    if (!owner) return { seeded: false };
    const stats = await seedCompanyData(ctx, company._id, owner, { directory: "rows", emailDomain: DEMO_EMAIL_DOMAIN });
    return { seeded: true, stats };
  },
});
