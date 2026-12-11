import { LOCAL_PREVIEW_SLUG, resolveEnabledSuiteApps } from "@itam/shared";
import { v } from "convex/values";
import { mutation, query } from "./_generated/server";
import { requireActor } from "./lib/access";
import { writeAudit } from "./lib/audit";
import { itamError } from "./lib/errors";
import { companyBySlugUnsafe, requireReadyOperator } from "./platform";
import { suiteAppKey } from "./validators";

/**
 * Which Nidus Suite apps are enabled for the signed-in person's company.
 * Never throws so the app shell can always render the 9-dot App Switcher.
 */
export const mine = query({
  args: {},
  handler: async (ctx) => {
    const access = await requireActor(ctx).catch(() => null);
    if (!access) {
      return { apps: resolveEnabledSuiteApps(undefined), companySlug: null as string | null };
    }
    return {
      apps: resolveEnabledSuiteApps(access.company.enabledApps),
      companySlug: access.company.slug,
    };
  },
});

/** Operator console: read a company's enabled Nidus Suite apps. */
export const companyApps = query({
  args: { slug: v.string() },
  handler: async (ctx, args) => {
    await requireReadyOperator(ctx);
    const company = await companyBySlugUnsafe(ctx, args.slug);
    if (!company) {
      throw itamError("NOT_FOUND", "Company was not found.");
    }
    return {
      slug: company.slug,
      apps: resolveEnabledSuiteApps(company.enabledApps),
    };
  },
});

/** Operator console: toggle which Nidus Suite apps are enabled for a company. */
export const setCompanyApps = mutation({
  args: {
    slug: v.string(),
    apps: v.array(suiteAppKey),
  },
  handler: async (ctx, args) => {
    const operator = await requireReadyOperator(ctx);
    const company = await companyBySlugUnsafe(ctx, args.slug);
    if (!company) {
      throw itamError("NOT_FOUND", "Company was not found.");
    }
    if (company.slug === LOCAL_PREVIEW_SLUG) {
      throw itamError("BAD_REQUEST", "The localhost preview company is not managed here.");
    }
    const before = resolveEnabledSuiteApps(company.enabledApps);
    const after = resolveEnabledSuiteApps(args.apps);
    if (after.length === 0) {
      throw itamError("BAD_REQUEST", "At least one Nidus Suite app must remain enabled.");
    }
    const now = Date.now();
    await ctx.db.patch(company._id, {
      enabledApps: after,
      updatedAt: now,
    });
    await writeAudit(ctx, {
      tenantId: company._id,
      actorOperatorId: operator.operator._id,
      action: "company.suite_apps.updated",
      entityTable: "tenants",
      entityId: String(company._id),
      beforeJson: JSON.stringify({ enabledApps: before }),
      afterJson: JSON.stringify({ enabledApps: after }),
    });
    return { slug: company.slug, apps: after };
  },
});
