import { v } from "convex/values";
import type { MutationCtx, QueryCtx } from "./_generated/server";
import { internalMutation, internalQuery, mutation, query } from "./_generated/server";
import { writeAudit } from "./lib/audit";
import { itamError } from "./lib/errors";
import {
  normalizeOperatorEmail,
  operatorByEmail,
  operatorBySubject,
  platformAdminEmail,
  platformEmailDecision,
  totpSatisfied,
} from "./lib/platformAuth";
import {
  assertTenetPatch,
  loadCompanyOverride,
  loadGlobalTenets,
  loadTenets,
  publicCompanyUrl,
  signupPolicy,
} from "./lib/tenets";
import { generateTotpSecret, otpauthUrl, totpMatches } from "./lib/totp";
import { mergeTenets, normalizeCompanyOverride, normalizeTenets } from "@itam/shared";

const TOTP_CODE = v.string();

function cleanName(value: string) {
  const name = value.trim();
  if (name.length < 2 || name.length > 80) {
    throw itamError("BAD_REQUEST", "Display name must be 2–80 characters.");
  }
  return name;
}

async function requireIdentity(ctx: QueryCtx | MutationCtx) {
  const identity = await ctx.auth.getUserIdentity();
  if (!identity) {
    throw itamError("UNAUTHENTICATED", "Sign in required.");
  }
  return identity;
}

async function operatorForIdentity(ctx: QueryCtx | MutationCtx) {
  const identity = await requireIdentity(ctx);
  const bySubject = await operatorBySubject(ctx, identity.subject);
  const operator = bySubject ?? (identity.email ? await operatorByEmail(ctx, identity.email) : null);
  if (!operator || operator.disabledAt) {
    throw itamError("FORBIDDEN", "This session is not a platform operator.");
  }
  if (operator.betterAuthUserId && operator.betterAuthUserId !== identity.subject) {
    throw itamError("FORBIDDEN", "This session is not a platform operator.");
  }
  return { identity, operator };
}

async function requireReadyOperator(ctx: QueryCtx | MutationCtx) {
  const found = await operatorForIdentity(ctx);
  if (!found.operator.totpEnrolled) {
    throw itamError("FORBIDDEN", "Enroll two-factor authentication before using the operator console.");
  }
  if (!totpSatisfied(found.operator)) {
    throw itamError("FORBIDDEN", "Enter the current two-factor code before using the operator console.");
  }
  return found;
}

function sessionState(operator: {
  email: string;
  displayName: string;
  totpEnrolled: boolean;
  totpVerifiedAt?: number;
}) {
  if (!operator.totpEnrolled) {
    return {
      state: "needs_enrollment" as const,
      email: operator.email,
      displayName: operator.displayName,
    };
  }
  if (!totpSatisfied(operator)) {
    return {
      state: "needs_totp" as const,
      email: operator.email,
      displayName: operator.displayName,
    };
  }
  return {
    state: "ready" as const,
    email: operator.email,
    displayName: operator.displayName,
  };
}

const sessionValidator = v.union(
  v.object({ state: v.literal("signed_out") }),
  v.object({ state: v.literal("not_operator"), email: v.string() }),
  v.object({
    state: v.union(v.literal("needs_enrollment"), v.literal("needs_totp"), v.literal("ready")),
    email: v.string(),
    displayName: v.string(),
  }),
);

export const bootstrapStatus = query({
  args: {},
  returns: v.object({ open: v.boolean(), emailConfigured: v.boolean() }),
  handler: async (ctx) => {
    const emailConfigured = platformAdminEmail().length > 0;
    const existing = await ctx.db.query("platformOperators").take(1);
    return { open: emailConfigured && existing.length === 0, emailConfigured };
  },
});

export const session = query({
  args: {},
  returns: sessionValidator,
  handler: async (ctx) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) {
      return { state: "signed_out" as const };
    }
    const bySubject = await operatorBySubject(ctx, identity.subject);
    const operator = bySubject ?? (identity.email ? await operatorByEmail(ctx, identity.email) : null);
    if (!operator || operator.disabledAt) {
      return { state: "not_operator" as const, email: identity.email ?? "" };
    }
    return sessionState(operator);
  },
});

export const bootstrap = mutation({
  args: { email: v.string(), displayName: v.string() },
  handler: async (ctx, args) => {
    const expected = platformAdminEmail();
    if (!expected) {
      throw itamError(
        "MISCONFIGURED",
        "Set ITAM_PLATFORM_ADMIN_EMAIL before the first platform operator can be created.",
      );
    }
    const existing = await ctx.db.query("platformOperators").take(1);
    if (existing.length > 0) {
      throw itamError("FORBIDDEN", "A platform operator already exists.");
    }
    const email = normalizeOperatorEmail(args.email);
    if (email !== expected) {
      throw itamError("FORBIDDEN", "That email is not the configured platform operator.");
    }
    const now = Date.now();
    const operatorId = await ctx.db.insert("platformOperators", {
      email,
      displayName: cleanName(args.displayName),
      totpEnrolled: false,
      createdAt: now,
      updatedAt: now,
    });
    await writeAudit(ctx, {
      actorOperatorId: operatorId,
      action: "platform.operator_bootstrapped",
      entityTable: "platformOperators",
      entityId: operatorId,
      afterJson: JSON.stringify({ email }),
    });
    return { email };
  },
});

export const linkSession = mutation({
  args: {},
  handler: async (ctx) => {
    const identity = await requireIdentity(ctx);
    const email = normalizeOperatorEmail(identity.email);
    const operator = email ? await operatorByEmail(ctx, email) : null;
    if (!operator || operator.disabledAt) {
      throw itamError("FORBIDDEN", "This session is not a platform operator.");
    }
    if (operator.betterAuthUserId && operator.betterAuthUserId !== identity.subject) {
      throw itamError("FORBIDDEN", "This operator is already linked to another sign-in.");
    }
    if (operator.betterAuthUserId !== identity.subject) {
      await ctx.db.patch(operator._id, { betterAuthUserId: identity.subject, updatedAt: Date.now() });
    }
    const users = await ctx.db
      .query("users")
      .withIndex("by_better_auth_user_id", (q) => q.eq("betterAuthUserId", identity.subject))
      .take(1);
    return { linked: true as const, companyUser: users.length > 0 };
  },
});

export const beginTotpEnrollment = mutation({
  args: {},
  handler: async (ctx) => {
    const { operator } = await operatorForIdentity(ctx);
    if (operator.totpEnrolled) {
      throw itamError("BAD_REQUEST", "Two-factor authentication is already enrolled.");
    }
    const secret = generateTotpSecret();
    await ctx.db.patch(operator._id, {
      totpSecret: secret,
      totpVerifiedAt: undefined,
      updatedAt: Date.now(),
    });
    return { secret, otpauthUrl: otpauthUrl(operator.email, secret) };
  },
});

export const confirmTotp = mutation({
  args: { code: TOTP_CODE },
  handler: async (ctx, args) => {
    const { operator } = await operatorForIdentity(ctx);
    if (operator.totpEnrolled) {
      throw itamError("BAD_REQUEST", "Two-factor authentication is already enrolled.");
    }
    if (!operator.totpSecret) {
      throw itamError("BAD_REQUEST", "Start two-factor setup before confirming a code.");
    }
    if (!(await totpMatches(operator.totpSecret, args.code, Date.now()))) {
      throw itamError("BAD_REQUEST", "That two-factor code did not match.");
    }
    const now = Date.now();
    await ctx.db.patch(operator._id, { totpEnrolled: true, totpVerifiedAt: now, updatedAt: now });
    await writeAudit(ctx, {
      actorOperatorId: operator._id,
      action: "platform.totp_enrolled",
      entityTable: "platformOperators",
      entityId: operator._id,
      afterJson: JSON.stringify({ enrolled: true }),
    });
    return { enrolled: true as const };
  },
});

export const verifyTotp = mutation({
  args: { code: TOTP_CODE },
  handler: async (ctx, args) => {
    const { operator } = await operatorForIdentity(ctx);
    if (!operator.totpEnrolled || !operator.totpSecret) {
      throw itamError("BAD_REQUEST", "Enroll a verification app first.");
    }
    if (!(await totpMatches(operator.totpSecret, args.code, Date.now()))) {
      throw itamError("BAD_REQUEST", "That two-factor code did not match.");
    }
    await ctx.db.patch(operator._id, { totpVerifiedAt: Date.now(), updatedAt: Date.now() });
    return { verified: true as const };
  },
});

const tenetValidator = v.object({
  discovery: v.object({
    requireHumanApproval: v.boolean(),
    neverAutoRetireOnAbsence: v.boolean(),
  }),
  freshdesk: v.object({
    windowDays: v.number(),
    qualifyingCount: v.number(),
    reviewsNeverAutoRetire: v.boolean(),
    recurringThreshold: v.number(),
  }),
  custody: v.object({
    acknowledgmentRequired: v.boolean(),
    intunePrimaryUserSuggestionOnly: v.boolean(),
  }),
  operations: v.object({
    countSyncNeverAutoCreates: v.boolean(),
    adjustmentsNeedApproval: v.boolean(),
  }),
  catalog: v.object({
    softArchiveOnly: v.boolean(),
    serialOptional: v.boolean(),
    tagUniquePerCompany: v.boolean(),
  }),
  notifications: v.object({
    quietHourStartUtc: v.number(),
    quietHourEndUtc: v.number(),
    digestHourUtc: v.number(),
    digestMinuteUtc: v.number(),
    ackReminderHours: v.array(v.number()),
  }),
  signup: v.object({
    publicEnabled: v.union(v.boolean(), v.null()),
    apexDomain: v.string(),
  }),
});

export const getTenets = query({
  args: {},
  returns: v.object({
    tenets: tenetValidator,
    apexDomain: v.string(),
    signupEnabled: v.boolean(),
  }),
  handler: async (ctx) => {
    await requireReadyOperator(ctx);
    const policy = await signupPolicy(ctx);
    return { tenets: policy.tenets, apexDomain: policy.apexDomain, signupEnabled: policy.enabled };
  },
});

export const updateTenets = mutation({
  args: { tenets: v.any() },
  handler: async (ctx, args) => {
    const { operator } = await requireReadyOperator(ctx);
    assertTenetPatch(args.tenets);
    const before = await loadGlobalTenets(ctx);
    const next = normalizeTenets(args.tenets);
    if (next.catalog.tagUniquePerCompany === false) {
      throw itamError("BAD_REQUEST", "Asset tags stay unique per company. Lookups use the tag as the business key.");
    }
    const now = Date.now();
    const existing = await ctx.db
      .query("platformSettings")
      .withIndex("by_key", (q) => q.eq("key", "global"))
      .unique();
    if (existing) {
      await ctx.db.patch(existing._id, { settingsJson: JSON.stringify(next), updatedAt: now });
    } else {
      await ctx.db.insert("platformSettings", { key: "global", settingsJson: JSON.stringify(next), updatedAt: now });
    }
    await writeAudit(ctx, {
      actorOperatorId: operator._id,
      action: "platform.tenets_updated",
      entityTable: "platformSettings",
      entityId: "global",
      beforeJson: JSON.stringify(before),
      afterJson: JSON.stringify(next),
    });
    return { tenets: next };
  },
});

export const companyTenets = query({
  args: { slug: v.string() },
  handler: async (ctx, args) => {
    await requireReadyOperator(ctx);
    const company = await companyBySlugUnsafe(ctx, args.slug);
    if (!company) {
      throw itamError("NOT_FOUND", "Company was not found.");
    }
    const override = await loadCompanyOverride(ctx, company._id);
    const effective = await loadTenets(ctx, company._id);
    return { slug: company.slug, override, effective };
  },
});

export const updateCompanyTenets = mutation({
  args: { slug: v.string(), override: v.any() },
  handler: async (ctx, args) => {
    const { operator } = await requireReadyOperator(ctx);
    assertTenetPatch(args.override);
    const company = await companyBySlugUnsafe(ctx, args.slug);
    if (!company) {
      throw itamError("NOT_FOUND", "Company was not found.");
    }
    const before = await loadCompanyOverride(ctx, company._id);
    const next = normalizeCompanyOverride(args.override);
    if (next.catalog?.tagUniquePerCompany === false) {
      throw itamError("BAD_REQUEST", "Asset tags stay unique per company. Lookups use the tag as the business key.");
    }
    const now = Date.now();
    const existing = await ctx.db
      .query("platformTenetOverrides")
      .withIndex("by_company", (q) => q.eq("tenantId", company._id))
      .unique();
    if (existing) {
      await ctx.db.patch(existing._id, { settingsJson: JSON.stringify(next), updatedAt: now });
    } else {
      await ctx.db.insert("platformTenetOverrides", {
        tenantId: company._id,
        settingsJson: JSON.stringify(next),
        updatedAt: now,
      });
    }
    const effective = mergeTenets(await loadGlobalTenets(ctx), next);
    await writeAudit(ctx, {
      tenantId: company._id,
      actorOperatorId: operator._id,
      action: "platform.company_tenets_updated",
      entityTable: "platformTenetOverrides",
      entityId: company._id,
      beforeJson: JSON.stringify(before),
      afterJson: JSON.stringify(next),
    });
    return { slug: company.slug, override: next, effective };
  },
});

export const clearCompanyTenets = mutation({
  args: { slug: v.string() },
  handler: async (ctx, args) => {
    const { operator } = await requireReadyOperator(ctx);
    const company = await companyBySlugUnsafe(ctx, args.slug);
    if (!company) {
      throw itamError("NOT_FOUND", "Company was not found.");
    }
    const existing = await ctx.db
      .query("platformTenetOverrides")
      .withIndex("by_company", (q) => q.eq("tenantId", company._id))
      .unique();
    if (existing) {
      const before = existing.settingsJson;
      await ctx.db.delete(existing._id);
      await writeAudit(ctx, {
        tenantId: company._id,
        actorOperatorId: operator._id,
        action: "platform.company_tenets_cleared",
        entityTable: "platformTenetOverrides",
        entityId: company._id,
        beforeJson: before,
        afterJson: "{}",
      });
    }
    return { cleared: true as const };
  },
});

export const listCompanies = query({
  args: {},
  handler: async (ctx) => {
    await requireReadyOperator(ctx);
    const policy = await signupPolicy(ctx);
    const rows = await ctx.db.query("tenants").take(50);
    return {
      companies: rows.map((company) => ({
        id: company._id,
        slug: company.slug,
        name: company.name,
        brandName: company.brandName,
        status: company.status,
        primaryColor: company.primaryColor,
        accentColor: company.accentColor,
        entraDirectoryId: company.entraDirectoryId ?? null,
        primaryContactName: company.primaryContactName ?? null,
        primaryContactEmail: company.primaryContactEmail ?? null,
        kind: company.slug === "local-preview" ? ("preview" as const) : ("customer" as const),
        url: company.slug === "local-preview" ? null : publicCompanyUrl(company.slug, policy.apexDomain),
        createdAt: company.createdAt,
      })),
      capped: rows.length >= 50,
    };
  },
});

export const setCompanyStatus = mutation({
  args: {
    slug: v.string(),
    status: v.union(v.literal("active"), v.literal("suspended")),
  },
  handler: async (ctx, args) => {
    const { operator } = await requireReadyOperator(ctx);
    const company = await companyBySlugUnsafe(ctx, args.slug);
    if (!company) {
      throw itamError("NOT_FOUND", "Company was not found.");
    }
    if (company.slug === "local-preview") {
      throw itamError("BAD_REQUEST", "The localhost preview company is not managed here.");
    }
    const now = Date.now();
    await ctx.db.patch(company._id, { status: args.status, updatedAt: now });
    await writeAudit(ctx, {
      tenantId: company._id,
      actorOperatorId: operator._id,
      action: args.status === "suspended" ? "platform.company_suspended" : "platform.company_reactivated",
      entityTable: "tenants",
      entityId: company._id,
      beforeJson: JSON.stringify({ status: company.status }),
      afterJson: JSON.stringify({ status: args.status, slug: company.slug }),
    });
    return { slug: company.slug, status: args.status };
  },
});

export const emailSignInAllowed = internalQuery({
  args: { email: v.string() },
  returns: v.object({ allowed: v.boolean(), reason: v.string() }),
  handler: async (ctx, args) => {
    const reason = await platformEmailDecision(ctx, args.email);
    return { allowed: reason === null, reason: reason ?? "" };
  },
});

export const clearTotpForEmail = internalMutation({
  args: { email: v.string() },
  handler: async (ctx, args) => {
    const operator = await operatorByEmail(ctx, args.email);
    if (!operator?.totpVerifiedAt) {
      return { cleared: false as const };
    }
    await ctx.db.patch(operator._id, { totpVerifiedAt: undefined, updatedAt: Date.now() });
    return { cleared: true as const };
  },
});

export const isOperatorSubject = internalQuery({
  args: { betterAuthUserId: v.string(), email: v.optional(v.string()) },
  returns: v.object({ operator: v.boolean() }),
  handler: async (ctx, args) => {
    const bySubject = await operatorBySubject(ctx, args.betterAuthUserId);
    if (bySubject && !bySubject.disabledAt) {
      return { operator: true };
    }
    if (args.email) {
      const byEmail = await operatorByEmail(ctx, args.email);
      if (byEmail && !byEmail.disabledAt) {
        return { operator: true };
      }
    }
    return { operator: false };
  },
});

export const apexDomain = internalQuery({
  args: {},
  returns: v.object({ apexDomain: v.string() }),
  handler: async (ctx) => {
    const policy = await signupPolicy(ctx);
    return { apexDomain: policy.apexDomain };
  },
});

async function companyBySlugUnsafe(ctx: QueryCtx | MutationCtx, slug: string) {
  const normalized = slug.trim().toLowerCase();
  if (!normalized) {
    return null;
  }
  return await ctx.db
    .query("tenants")
    .withIndex("by_slug", (q) => q.eq("slug", normalized))
    .unique();
}
