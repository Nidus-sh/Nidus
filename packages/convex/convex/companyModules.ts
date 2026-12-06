import {
  COMPANY_FEATURE_DETAILS,
  COMPANY_FEATURES,
  DEFAULT_DISTANCE_UNIT,
  effectiveFeatures,
  featuresAllowedByPlan,
} from "@itam/shared";
import { v } from "convex/values";
import { mutation, query } from "./_generated/server";
import { requireActor, requirePermission } from "./lib/access";
import { writeAudit } from "./lib/audit";
import { itamError } from "./lib/errors";
import { loadModules } from "./lib/features";
import { companyEntitlements } from "./lib/billing";
import { companyFeature, distanceUnit } from "./validators";

const CURRENCY = /^[A-Z]{3}$/;

/**
 * Which optional modules are on for the signed-in person's company (#86).
 * Every signed-in person reads it, so the web nav and the iOS tabs can hide
 * what is off. Settings that are not secret come along.
 */
export const mine = query({
  args: {},
  handler: async (ctx) => {
    // Never throws, so the app shell can always ask; signed out means nothing is on.
    const access = await requireActor(ctx).catch(() => null);
    if (!access) return { features: [], distanceUnit: DEFAULT_DISTANCE_UNIT, entriesNeedProject: false };
    const modules = await loadModules(ctx, access.company._id);
    return {
      features: modules.features,
      distanceUnit: modules.distanceUnit,
      entriesNeedProject: modules.entriesNeedProject,
    };
  },
});

/** Administration → Features: every module, whether it is on, and the module settings. */
export const settings = query({
  args: {},
  handler: async (ctx) => {
    const access = await requirePermission(ctx, "admin.access");
    const modules = await loadModules(ctx, access.company._id);
    const allowed = featuresAllowedByPlan(COMPANY_FEATURES, await companyEntitlements(ctx, access.company));
    // The switch shows what is on, defaults included.
    const enabled = new Set(
      COMPANY_FEATURES.filter((key) =>
        COMPANY_FEATURE_DETAILS[key].defaultOn
          ? !(modules.row?.disabled ?? []).includes(key)
          : (modules.row?.enabled ?? []).includes(key),
      ),
    );
    return {
      modules: COMPANY_FEATURES.map((key) => ({
        key,
        label: COMPANY_FEATURE_DETAILS[key].label,
        description: COMPANY_FEATURE_DETAILS[key].description,
        requires: [...COMPANY_FEATURE_DETAILS[key].requires],
        requiresAny: [...(COMPANY_FEATURE_DETAILS[key].requiresAny ?? [])],
        group: COMPANY_FEATURE_DETAILS[key].group,
        enabled: enabled.has(key),
        effective: modules.features.includes(key),
        /** The plan leaves this module out (#97); the switch is kept for when it upgrades. */
        planBlocked: !allowed.includes(key),
      })),
      distanceUnit: modules.distanceUnit,
      entriesNeedProject: modules.entriesNeedProject,
      laborRateMinor: modules.laborRateMinor,
      laborCurrency: modules.laborCurrency,
    };
  },
});

/**
 * Save the module switches and settings. Turning a module off never deletes
 * its data; turning it back on shows it again.
 */
export const save = mutation({
  args: {
    enabled: v.array(companyFeature),
    distanceUnit: distanceUnit,
    entriesNeedProject: v.boolean(),
    laborRateMinor: v.union(v.number(), v.null()),
    laborCurrency: v.union(v.string(), v.null()),
  },
  handler: async (ctx, args) => {
    const access = await requirePermission(ctx, "admin.access");
    const wanted = new Set(args.enabled);
    // Opt-in modules are stored when on; default-on modules when off.
    const enabled = COMPANY_FEATURES.filter((key) => !COMPANY_FEATURE_DETAILS[key].defaultOn && wanted.has(key));
    const disabled = COMPANY_FEATURES.filter((key) => COMPANY_FEATURE_DETAILS[key].defaultOn && !wanted.has(key));
    const laborCurrency = args.laborCurrency?.trim().toUpperCase() || null;
    if ((args.laborRateMinor === null) !== (laborCurrency === null)) {
      throw itamError("BAD_REQUEST", "The hourly labor cost and its currency are saved together.");
    }
    if (args.laborRateMinor !== null && (!Number.isSafeInteger(args.laborRateMinor) || args.laborRateMinor < 0 || args.laborRateMinor > 100_000_000)) {
      throw itamError("BAD_REQUEST", "The hourly labor cost must be a whole number of minor units.");
    }
    if (laborCurrency !== null && !CURRENCY.test(laborCurrency)) {
      throw itamError("BAD_REQUEST", "Use a three-letter currency code such as USD.");
    }
    const now = Date.now();
    const existing = (await loadModules(ctx, access.company._id)).row;
    const before = existing
      ? {
          enabled: existing.enabled,
          disabled: existing.disabled ?? [],
          distanceUnit: existing.distanceUnit,
          entriesNeedProject: existing.entriesNeedProject,
          laborRateMinor: existing.laborRateMinor ?? null,
          laborCurrency: existing.laborCurrency ?? null,
        }
      : { enabled: [], disabled: [], distanceUnit: DEFAULT_DISTANCE_UNIT, entriesNeedProject: false, laborRateMinor: null, laborCurrency: null };
    const after = {
      enabled,
      disabled,
      distanceUnit: args.distanceUnit,
      entriesNeedProject: args.entriesNeedProject,
      laborRateMinor: args.laborRateMinor,
      laborCurrency,
    };
    if (JSON.stringify(before) === JSON.stringify(after)) {
      return { features: effectiveFeatures(enabled, disabled) };
    }
    const fields = {
      enabled,
      disabled,
      distanceUnit: args.distanceUnit,
      entriesNeedProject: args.entriesNeedProject,
      laborRateMinor: args.laborRateMinor ?? undefined,
      laborCurrency: laborCurrency ?? undefined,
      updatedByUserId: access.user._id,
      updatedAt: now,
    };
    if (existing) {
      await ctx.db.patch(existing._id, fields);
    } else {
      await ctx.db.insert("companyModules", { tenantId: access.company._id, ...fields });
    }
    await writeAudit(ctx, {
      tenantId: access.company._id,
      actorUserId: access.user._id,
      action: "admin.modules_updated",
      entityTable: "companyModules",
      entityId: access.company._id,
      beforeJson: JSON.stringify(before),
      afterJson: JSON.stringify(after),
    });
    return { features: effectiveFeatures(enabled, disabled) };
  },
});
