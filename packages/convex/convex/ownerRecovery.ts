import { LOCAL_PREVIEW_SLUG } from "@itam/shared";
import { v } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel";
import type { MutationCtx, QueryCtx } from "./_generated/server";
import { internalMutation, mutation, query } from "./_generated/server";
import { requirePermission } from "./lib/access";
import { writeAudit } from "./lib/audit";
import { companyBySlug } from "./lib/company";
import { itamError } from "./lib/errors";
import { hashPassword, verifyPassword } from "./lib/password";
import { generateTotpSecret, otpauthUrl, totpMatches } from "./lib/totp";

const MISMATCH = "Those owner recovery credentials did not match.";
const UNAVAILABLE = "Owner recovery is not available for this company.";

const recoveryState = v.object({
  passwordSet: v.boolean(),
  totpEnrolled: v.boolean(),
  ready: v.boolean(),
  disabledAt: v.union(v.number(), v.null()),
  email: v.union(v.string(), v.null()),
});

const candidate = v.object({
  id: v.id("users"),
  displayName: v.string(),
  email: v.union(v.string(), v.null()),
});

type AccessCtx = QueryCtx | MutationCtx;

function normalizeEmail(email: string) {
  return email.trim().toLowerCase();
}

function validEmail(email: string) {
  return email.includes("@") && email.length <= 120 && !/\s/.test(email) && email.split("@")[1]?.includes(".");
}

function requirePassword(password: string) {
  if (password.length < 12 || password.length > 128 || /[\u0000-\u001f]/.test(password)) {
    throw itamError("BAD_REQUEST", "Password must be 12–128 characters.");
  }
  return password;
}

function recoveryReady(row: Doc<"ownerRecovery"> | null) {
  return Boolean(
    row && !row.disabledAt && row.totpEnrolled && row.passwordHash && row.totpSecret && row.email,
  );
}

async function recoveryForCompany(ctx: AccessCtx, tenantId: Id<"tenants">) {
  return await ctx.db
    .query("ownerRecovery")
    .withIndex("by_company", (q) => q.eq("tenantId", tenantId))
    .unique();
}

async function hasAdminRole(ctx: AccessCtx, userId: Id<"users">) {
  const grants = await ctx.db
    .query("userRoleGrants")
    .withIndex("by_user", (q) => q.eq("userId", userId))
    .take(20);
  for (const grant of grants) {
    const role = await ctx.db.get(grant.roleId);
    if (role && !role.isArchived && role.key === "admin") {
      return true;
    }
  }
  return false;
}

function activeOwner(company: Doc<"tenants">, owner: Doc<"users"> | null) {
  return Boolean(owner && !owner.isArchived && owner.accountEnabled && owner.tenantId === company._id);
}

async function loadOwner(ctx: AccessCtx, company: Doc<"tenants">) {
  if (!company.ownerUserId) {
    return null;
  }
  return await ctx.db.get(company.ownerUserId);
}

async function requireOwner(ctx: AccessCtx) {
  const access = await requirePermission(ctx, "admin.access");
  if (access.company.slug === LOCAL_PREVIEW_SLUG) {
    throw itamError("FORBIDDEN", "The local preview company does not use owner recovery.");
  }
  if (!access.company.ownerUserId || access.company.ownerUserId !== access.user._id) {
    throw itamError("FORBIDDEN", "Only the company owner can manage owner recovery.");
  }
  return access;
}

function assertAuditSafe(value: unknown, secrets: string[]) {
  const encoded = JSON.stringify(value);
  for (const secret of secrets) {
    if (secret.length >= 8 && encoded.includes(secret)) {
      throw itamError("BAD_REQUEST", "Choose a different password.");
    }
  }
}

async function auditOwner(
  ctx: MutationCtx,
  event: {
    tenantId: Id<"tenants">;
    actorUserId: Id<"users">;
    action: string;
    entityId: string;
    afterJson: string;
  },
  secrets: string[],
) {
  assertAuditSafe(event, secrets);
  await writeAudit(ctx, {
    tenantId: event.tenantId,
    actorUserId: event.actorUserId,
    action: event.action,
    entityTable: "ownerRecovery",
    entityId: event.entityId,
    afterJson: event.afterJson,
  });
}

async function adminCandidates(ctx: AccessCtx, companyId: Id<"tenants">, except: Id<"users">) {
  const users = await ctx.db
    .query("users")
    .withIndex("by_tenant", (q) => q.eq("tenantId", companyId))
    .take(50);
  const candidates = [];
  for (const user of users) {
    if (user._id === except || user.isArchived || !user.accountEnabled) {
      continue;
    }
    if (await hasAdminRole(ctx, user._id)) {
      candidates.push({
        id: user._id,
        displayName: user.displayName,
        email: user.email ?? null,
      });
    }
  }
  return candidates;
}

function publicRecovery(row: Doc<"ownerRecovery"> | null, revealEmail: boolean) {
  const active = Boolean(row && !row.disabledAt);
  return {
    passwordSet: Boolean(active && row?.passwordHash),
    totpEnrolled: Boolean(active && row?.totpEnrolled),
    ready: recoveryReady(row),
    disabledAt: row?.disabledAt ?? null,
    email: revealEmail ? (row?.email ?? null) : null,
  };
}

export const signInAvailable = query({
  args: { slug: v.string() },
  returns: v.object({ available: v.boolean() }),
  handler: async (ctx, args) => {
    const company = await companyBySlug(ctx, args.slug);
    if (!company || company.status !== "active" || company.slug === LOCAL_PREVIEW_SLUG) {
      return { available: false };
    }
    const row = await recoveryForCompany(ctx, company._id);
    return { available: recoveryReady(row) && company.ownerUserId === row?.userId };
  },
});

export const getStatus = query({
  args: {},
  returns: v.object({
    slug: v.string(),
    isOwner: v.boolean(),
    canClaim: v.boolean(),
    owner: v.union(candidate, v.null()),
    recovery: recoveryState,
    transferCandidates: v.array(candidate),
  }),
  handler: async (ctx) => {
    const access = await requirePermission(ctx, "admin.access");
    const company = access.company;
    const owner = await loadOwner(ctx, company);
    const ownerIsActive = activeOwner(company, owner);
    const isOwner = Boolean(ownerIsActive && owner && owner._id === access.user._id);
    const preview = company.slug === LOCAL_PREVIEW_SLUG;
    const row = preview ? null : await recoveryForCompany(ctx, company._id);
    return {
      slug: company.slug,
      isOwner,
      canClaim: !preview && !ownerIsActive,
      owner:
        owner && owner.tenantId === company._id
          ? { id: owner._id, displayName: owner.displayName, email: owner.email ?? null }
          : null,
      recovery: publicRecovery(row, isOwner),
      transferCandidates: isOwner ? await adminCandidates(ctx, company._id, access.user._id) : [],
    };
  },
});

export const claim = mutation({
  args: {},
  handler: async (ctx) => {
    const access = await requirePermission(ctx, "admin.access");
    if (access.company.slug === LOCAL_PREVIEW_SLUG) {
      throw itamError("FORBIDDEN", "The local preview company does not use owner recovery.");
    }
    const owner = await loadOwner(ctx, access.company);
    if (activeOwner(access.company, owner)) {
      throw itamError("FORBIDDEN", "This company already has an owner.");
    }
    const now = Date.now();
    await ctx.db.patch(access.company._id, { ownerUserId: access.user._id, updatedAt: now });
    await writeAudit(ctx, {
      tenantId: access.company._id,
      actorUserId: access.user._id,
      action: "owner.assigned",
      entityTable: "tenants",
      entityId: access.company._id,
      afterJson: JSON.stringify({ source: "admin_claim" }),
    });
    return { ownerUserId: access.user._id };
  },
});

export const transfer = mutation({
  args: { userId: v.id("users") },
  handler: async (ctx, args) => {
    const access = await requireOwner(ctx);
    if (args.userId === access.user._id) {
      throw itamError("BAD_REQUEST", "Choose another Admin to become the owner.");
    }
    const target = await ctx.db.get(args.userId);
    if (!target || target.tenantId !== access.company._id || target.isArchived || !target.accountEnabled) {
      throw itamError("NOT_FOUND", "That person was not found.");
    }
    if (!(await hasAdminRole(ctx, target._id))) {
      throw itamError("BAD_REQUEST", "Ownership can move only to an Admin in this company.");
    }
    const row = await recoveryForCompany(ctx, access.company._id);
    const now = Date.now();
    if (row && (row.passwordHash || row.totpSecret || row.totpEnrolled)) {
      await clearRecovery(ctx, row, now);
      await auditOwner(
        ctx,
        {
          tenantId: access.company._id,
          actorUserId: access.user._id,
          action: "owner.recovery_disabled",
          entityId: row._id,
          afterJson: JSON.stringify({ reason: "ownership_transferred" }),
        },
        [],
      );
    }
    await ctx.db.patch(access.company._id, { ownerUserId: target._id, updatedAt: now });
    await writeAudit(ctx, {
      tenantId: access.company._id,
      actorUserId: access.user._id,
      action: "owner.transferred",
      entityTable: "tenants",
      entityId: access.company._id,
      afterJson: JSON.stringify({ toUserId: target._id }),
    });
    return { ownerUserId: target._id };
  },
});

export const setPassword = mutation({
  args: { password: v.string() },
  handler: async (ctx, args) => {
    const access = await requireOwner(ctx);
    const email = normalizeEmail(access.user.email ?? "");
    if (!validEmail(email)) {
      throw itamError("BAD_REQUEST", "The owner account needs an email before recovery can be enrolled.");
    }
    const password = requirePassword(args.password);
    if (password.toLowerCase() === email) {
      throw itamError("BAD_REQUEST", "Choose a password that is not the owner email.");
    }
    const hash = await hashPassword(password);
    const now = Date.now();
    const existing = await recoveryForCompany(ctx, access.company._id);
    const rotating = Boolean(existing && existing.totpEnrolled && !existing.disabledAt && existing.passwordHash);
    let entityId: string;
    if (!existing) {
      entityId = await ctx.db.insert("ownerRecovery", {
        tenantId: access.company._id,
        userId: access.user._id,
        email,
        passwordHash: hash,
        passwordSetAt: now,
        totpEnrolled: false,
        createdAt: now,
        updatedAt: now,
      });
    } else if (rotating) {
      await ctx.db.patch(existing._id, {
        userId: access.user._id,
        email,
        passwordHash: hash,
        passwordSetAt: now,
        updatedAt: now,
      });
      entityId = existing._id;
    } else {
      await ctx.db.patch(existing._id, {
        userId: access.user._id,
        email,
        passwordHash: hash,
        passwordSetAt: now,
        totpSecret: undefined,
        totpEnrolled: false,
        totpVerifiedAt: undefined,
        disabledAt: undefined,
        updatedAt: now,
      });
      entityId = existing._id;
    }
    const afterJson = JSON.stringify({ passwordSet: true, rotated: rotating });
    await auditOwner(
      ctx,
      {
        tenantId: access.company._id,
        actorUserId: access.user._id,
        action: "owner.recovery_password_set",
        entityId,
        afterJson,
      },
      [password, hash],
    );
    return { passwordSet: true as const };
  },
});

export const beginTotpEnrollment = mutation({
  args: {},
  handler: async (ctx) => {
    const access = await requireOwner(ctx);
    const row = await recoveryForCompany(ctx, access.company._id);
    if (!row?.passwordHash || row.disabledAt) {
      throw itamError("BAD_REQUEST", "Set a recovery password before the verification app.");
    }
    if (row.totpEnrolled) {
      throw itamError("BAD_REQUEST", "The verification app is already enrolled. Disable recovery to replace it.");
    }
    const secret = generateTotpSecret();
    await ctx.db.patch(row._id, {
      totpSecret: secret,
      totpVerifiedAt: undefined,
      updatedAt: Date.now(),
    });
    return {
      secret,
      otpauthUrl: otpauthUrl(row.email, secret, `ITAM ${access.company.slug}`),
    };
  },
});

export const confirmTotp = mutation({
  args: { code: v.string() },
  handler: async (ctx, args) => {
    const access = await requireOwner(ctx);
    const row = await recoveryForCompany(ctx, access.company._id);
    if (!row?.passwordHash || row.disabledAt) {
      throw itamError("BAD_REQUEST", "Set a recovery password before the verification app.");
    }
    if (row.totpEnrolled) {
      throw itamError("BAD_REQUEST", "The verification app is already enrolled.");
    }
    if (!row.totpSecret) {
      throw itamError("BAD_REQUEST", "Start verification setup before confirming a code.");
    }
    if (!(await totpMatches(row.totpSecret, args.code, Date.now()))) {
      throw itamError("BAD_REQUEST", "That verification code did not match.");
    }
    const now = Date.now();
    await ctx.db.patch(row._id, { totpEnrolled: true, totpVerifiedAt: now, updatedAt: now });
    const secret = row.totpSecret;
    await auditOwner(
      ctx,
      {
        tenantId: access.company._id,
        actorUserId: access.user._id,
        action: "owner.recovery_totp_verified",
        entityId: row._id,
        afterJson: JSON.stringify({ totpVerified: true }),
      },
      [secret],
    );
    await auditOwner(
      ctx,
      {
        tenantId: access.company._id,
        actorUserId: access.user._id,
        action: "owner.recovery_enrolled",
        entityId: row._id,
        afterJson: JSON.stringify({ enrolled: true }),
      },
      [secret],
    );
    return { enrolled: true as const };
  },
});

export const disable = mutation({
  args: {},
  handler: async (ctx) => {
    const access = await requireOwner(ctx);
    const row = await recoveryForCompany(ctx, access.company._id);
    if (!row) {
      return { disabled: true as const };
    }
    const secret = row.totpSecret ?? "";
    const hash = row.passwordHash ?? "";
    await clearRecovery(ctx, row, Date.now());
    await auditOwner(
      ctx,
      {
        tenantId: access.company._id,
        actorUserId: access.user._id,
        action: "owner.recovery_disabled",
        entityId: row._id,
        afterJson: JSON.stringify({ disabled: true }),
      },
      [secret, hash],
    );
    return { disabled: true as const };
  },
});

export const consumeSignIn = internalMutation({
  args: {
    slug: v.string(),
    email: v.string(),
    password: v.string(),
    code: v.string(),
  },
  returns: v.object({
    betterAuthUserId: v.string(),
    email: v.string(),
  }),
  handler: async (ctx, args) => {
    const company = await companyBySlug(ctx, args.slug);
    if (!company || company.status !== "active" || company.slug === LOCAL_PREVIEW_SLUG) {
      throw itamError("FORBIDDEN", UNAVAILABLE);
    }
    const row = await recoveryForCompany(ctx, company._id);
    if (!recoveryReady(row) || !row || company.ownerUserId !== row.userId) {
      throw itamError("FORBIDDEN", UNAVAILABLE);
    }
    if (args.password.length < 12 || args.password.length > 128 || args.code.length > 16 || args.email.length > 120) {
      throw itamError("FORBIDDEN", MISMATCH);
    }
    const email = normalizeEmail(args.email);
    const passwordOk = await verifyPassword(row.passwordHash ?? "", args.password);
    const emailOk = email === row.email;
    const totpOk =
      passwordOk && emailOk ? await totpMatches(row.totpSecret ?? "", args.code, Date.now()) : false;
    if (!passwordOk || !emailOk || !totpOk) {
      throw itamError("FORBIDDEN", MISMATCH);
    }
    const user = await ctx.db.get(row.userId);
    if (
      !user ||
      user.tenantId !== company._id ||
      user.isArchived ||
      !user.accountEnabled ||
      !user.betterAuthUserId
    ) {
      throw itamError("FORBIDDEN", MISMATCH);
    }
    const now = Date.now();
    await ctx.db.patch(row._id, { totpVerifiedAt: now, updatedAt: now });
    await auditOwner(
      ctx,
      {
        tenantId: company._id,
        actorUserId: user._id,
        action: "owner.recovery_signed_in",
        entityId: row._id,
        afterJson: JSON.stringify({ method: "owner_recovery" }),
      },
      [args.password, args.code, row.totpSecret ?? "", row.passwordHash ?? ""],
    );
    return { betterAuthUserId: user.betterAuthUserId, email: row.email };
  },
});

async function clearRecovery(ctx: MutationCtx, row: Doc<"ownerRecovery">, now: number) {
  await ctx.db.patch(row._id, {
    passwordHash: undefined,
    passwordSetAt: undefined,
    totpSecret: undefined,
    totpEnrolled: false,
    totpVerifiedAt: undefined,
    disabledAt: now,
    updatedAt: now,
  });
}
