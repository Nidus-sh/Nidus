import { LOCAL_PREVIEW_SLUG, PRODUCT_NAME } from "@itam/shared";
import { v } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel";
import type { MutationCtx, QueryCtx } from "./_generated/server";
import { internalMutation, internalQuery, mutation, query } from "./_generated/server";
import { requirePermission } from "./lib/access";
import { writeAudit } from "./lib/audit";
import { companyBySlug } from "./lib/company";
import { itamError } from "./lib/errors";
import { clearAttemptWindow, lockedUntilForKeys, noteAllowedFailure } from "./lib/attemptWindow";
import { normalizeClientIp } from "./lib/clientIp";
import { isStoredPasswordHash } from "./lib/password";
import { normalizeRecoveryEmail } from "./lib/ownerRecoveryVerify";
import { totpCounterFresh } from "./lib/totp";
import { generateTotpSecret, otpauthUrl } from "./lib/totp";
import { openSecret, sealSecret } from "./lib/secretBox";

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
  return normalizeRecoveryEmail(email);
}

function validEmail(email: string) {
  return email.includes("@") && email.length <= 120 && !/\s/.test(email) && email.split("@")[1]?.includes(".");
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

const attemptKeyArgs = {
  slug: v.string(),
  email: v.string(),
  clientIp: v.optional(v.string()),
  nowMs: v.optional(v.number()),
};

const signInResult = v.object({
  status: v.union(v.literal("ok"), v.literal("mismatch"), v.literal("unavailable"), v.literal("locked")),
  betterAuthUserId: v.union(v.string(), v.null()),
  email: v.union(v.string(), v.null()),
  retryAt: v.union(v.number(), v.null()),
});

function boundedNow(nowMs: number | undefined) {
  const now = nowMs ?? Date.now();
  if (!Number.isFinite(now) || now < 0) {
    return Date.now();
  }
  return now;
}

function attemptEmail(email: string) {
  return normalizeEmail(email).slice(0, 120);
}

function attemptSlug(slug: string) {
  return slug.trim().toLowerCase().slice(0, 80);
}

function optionalIp(value: string | undefined) {
  return normalizeClientIp(value);
}

function signInKeys(slug: string, email: string, clientIp: string | null) {
  const keys = [`owner-sign-in:email:${attemptSlug(slug)}:${attemptEmail(email)}`];
  if (clientIp) {
    keys.push(`owner-sign-in:ip:${clientIp}`);
  }
  return keys;
}

async function userForAuthId(ctx: AccessCtx, betterAuthUserId: string, tenantId: Id<"tenants">) {
  const matches = await ctx.db
    .query("users")
    .withIndex("by_better_auth_user_id", (q) => q.eq("betterAuthUserId", betterAuthUserId))
    .take(5);
  return matches.find((user) => user.tenantId === tenantId) ?? null;
}

async function companyForSession(ctx: AccessCtx, slug: string, betterAuthUserId: string) {
  const company = await companyBySlug(ctx, slug);
  if (!company || company.status !== "active" || company.slug === LOCAL_PREVIEW_SLUG) {
    return null;
  }
  const user = await userForAuthId(ctx, betterAuthUserId, company._id);
  if (!user || user.isArchived || !user.accountEnabled || company.ownerUserId !== user._id) {
    return null;
  }
  return { company, user };
}

async function savePasswordHash(
  ctx: MutationCtx,
  company: Doc<"tenants">,
  user: Doc<"users">,
  passwordHash: string,
) {
  const email = normalizeEmail(user.email ?? "");
  if (!validEmail(email)) {
    throw itamError("BAD_REQUEST", "The owner account needs an email before recovery can be enrolled.");
  }
  if (!isStoredPasswordHash(passwordHash)) {
    throw itamError("BAD_REQUEST", "Password must be 12–128 characters.");
  }
  const now = Date.now();
  const existing = await recoveryForCompany(ctx, company._id);
  const rotating = Boolean(existing && existing.totpEnrolled && !existing.disabledAt && existing.passwordHash);
  let entityId: string;
  if (!existing) {
    entityId = await ctx.db.insert("ownerRecovery", {
      tenantId: company._id,
      userId: user._id,
      email,
      passwordHash,
      passwordSetAt: now,
      totpEnrolled: false,
      createdAt: now,
      updatedAt: now,
    });
  } else if (rotating) {
    await ctx.db.patch(existing._id, {
      userId: user._id,
      email,
      passwordHash,
      passwordSetAt: now,
      updatedAt: now,
    });
    entityId = existing._id;
  } else {
    await ctx.db.patch(existing._id, {
      userId: user._id,
      email,
      passwordHash,
      passwordSetAt: now,
      totpSecret: undefined,
      totpLastCounter: undefined,
      totpEnrolled: false,
      totpVerifiedAt: undefined,
      disabledAt: undefined,
      updatedAt: now,
    });
    entityId = existing._id;
  }
  await auditOwner(
    ctx,
    {
      tenantId: company._id,
      actorUserId: user._id,
      action: "owner.recovery_password_set",
      entityId,
      afterJson: JSON.stringify({ passwordSet: true, rotated: rotating }),
    },
    [passwordHash],
  );
}

export const sessionOwner = internalQuery({
  args: { slug: v.string(), betterAuthUserId: v.string() },
  returns: v.object({
    email: v.union(v.string(), v.null()),
    isOwner: v.boolean(),
  }),
  handler: async (ctx, args) => {
    const found = await companyForSession(ctx, args.slug, args.betterAuthUserId);
    if (!found) {
      return { email: null, isOwner: false };
    }
    const email = normalizeEmail(found.user.email ?? "");
    return { email: validEmail(email) ? email : null, isOwner: true };
  },
});

export const storePasswordForSession = internalMutation({
  args: {
    slug: v.string(),
    betterAuthUserId: v.string(),
    passwordHash: v.string(),
  },
  returns: v.object({ passwordSet: v.literal(true) }),
  handler: async (ctx, args) => {
    const found = await companyForSession(ctx, args.slug, args.betterAuthUserId);
    if (!found) {
      throw itamError("FORBIDDEN", "Only the company owner can manage owner recovery.");
    }
    await savePasswordHash(ctx, found.company, found.user, args.passwordHash);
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
      totpSecret: sealSecret(secret, "totp", row.tenantId),
      totpLastCounter: undefined,
      totpVerifiedAt: undefined,
      updatedAt: Date.now(),
    });
    return {
      secret,
      otpauthUrl: otpauthUrl(row.email, secret, `${PRODUCT_NAME} ${access.company.slug}`),
    };
  },
});

const enrollmentResult = v.object({
  status: v.union(v.literal("ok"), v.literal("mismatch"), v.literal("unavailable"), v.literal("locked")),
  retryAt: v.union(v.number(), v.null()),
});

function enrollmentKeys(companyId: Id<"tenants">, userId: Id<"users">, clientIp: string | null) {
  const keys = [`owner-enroll:${companyId}:${userId}`];
  if (clientIp) {
    keys.push(`owner-enroll:ip:${clientIp}`);
  }
  return keys;
}

export const enrollmentGate = internalQuery({
  args: {
    slug: v.string(),
    betterAuthUserId: v.string(),
    clientIp: v.optional(v.string()),
    nowMs: v.optional(v.number()),
  },
  returns: v.object({
    allowed: v.boolean(),
    retryAt: v.union(v.number(), v.null()),
  }),
  handler: async (ctx, args) => {
    const found = await companyForSession(ctx, args.slug, args.betterAuthUserId);
    if (!found) {
      return { allowed: true, retryAt: null };
    }
    return await gateForKeys(ctx, enrollmentKeys(found.company._id, found.user._id, optionalIp(args.clientIp)), boundedNow(args.nowMs));
  },
});

export const enrollmentMaterial = internalQuery({
  args: { slug: v.string(), betterAuthUserId: v.string() },
  returns: v.object({
    pending: v.boolean(),
    totpSecret: v.union(v.string(), v.null()),
  }),
  handler: async (ctx, args) => {
    const found = await companyForSession(ctx, args.slug, args.betterAuthUserId);
    if (!found) {
      return { pending: false, totpSecret: null };
    }
    const row = await recoveryForCompany(ctx, found.company._id);
    const pending = Boolean(
      row && !row.disabledAt && row.passwordHash && row.totpSecret && !row.totpEnrolled && row.userId === found.user._id,
    );
    return { pending, totpSecret: pending ? (openSecret(row?.totpSecret, "totp", row?.tenantId) ?? null) : null };
  },
});

export const commitEnrollment = internalMutation({
  args: {
    slug: v.string(),
    betterAuthUserId: v.string(),
    clientIp: v.optional(v.string()),
    matched: v.boolean(),
    counter: v.optional(v.number()),
    nowMs: v.optional(v.number()),
  },
  returns: enrollmentResult,
  handler: async (ctx, args) => {
    const now = boundedNow(args.nowMs);
    const found = await companyForSession(ctx, args.slug, args.betterAuthUserId);
    if (!found) {
      return { status: "unavailable" as const, retryAt: null };
    }
    const keys = enrollmentKeys(found.company._id, found.user._id, optionalIp(args.clientIp));
    const gate = await gateForKeys(ctx, keys, now);
    if (!gate.allowed) {
      return { status: "locked" as const, retryAt: gate.retryAt };
    }
    const row = await recoveryForCompany(ctx, found.company._id);
    const pending = Boolean(
      row && !row.disabledAt && row.passwordHash && row.totpSecret && !row.totpEnrolled && row.userId === found.user._id,
    );
    if (!pending || !row) {
      return { status: "unavailable" as const, retryAt: null };
    }
    if (!args.matched || !totpCounterFresh(args.counter, row.totpLastCounter)) {
      const retryAt = await recordFailures(ctx, keys, found.company._id, found.user._id, "enrollment", now);
      return { status: "mismatch" as const, retryAt };
    }
    await ctx.db.patch(row._id, { totpEnrolled: true, totpVerifiedAt: now, totpLastCounter: args.counter, updatedAt: now });
    await clearKeys(ctx, keys);
    const secret = row.totpSecret ?? "";
    await auditOwner(
      ctx,
      {
        tenantId: found.company._id,
        actorUserId: found.user._id,
        action: "owner.recovery_totp_verified",
        entityId: row._id,
        afterJson: JSON.stringify({ totpVerified: true }),
      },
      [secret],
    );
    await auditOwner(
      ctx,
      {
        tenantId: found.company._id,
        actorUserId: found.user._id,
        action: "owner.recovery_enrolled",
        entityId: row._id,
        afterJson: JSON.stringify({ enrolled: true }),
      },
      [secret],
    );
    return { status: "ok" as const, retryAt: null };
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

export const signInGate = internalQuery({
  args: attemptKeyArgs,
  returns: v.object({
    allowed: v.boolean(),
    retryAt: v.union(v.number(), v.null()),
  }),
  handler: async (ctx, args) => {
    return await gateForKeys(
      ctx,
      signInKeys(args.slug, args.email, optionalIp(args.clientIp)),
      boundedNow(args.nowMs),
    );
  },
});

export const signInMaterial = internalQuery({
  args: { slug: v.string(), email: v.string() },
  returns: v.object({
    ready: v.boolean(),
    email: v.union(v.string(), v.null()),
    passwordHash: v.union(v.string(), v.null()),
    totpSecret: v.union(v.string(), v.null()),
  }),
  handler: async (ctx, args) => {
    const loaded = await readyRecovery(ctx, args.slug);
    if (!loaded || args.email.length > 120) {
      return { ready: false, email: null, passwordHash: null, totpSecret: null };
    }
    return {
      ready: true,
      email: loaded.row.email,
      passwordHash: loaded.row.passwordHash ?? null,
      totpSecret: openSecret(loaded.row.totpSecret, "totp", loaded.row.tenantId) ?? null,
    };
  },
});

export const commitSignIn = internalMutation({
  args: {
    ...attemptKeyArgs,
    matched: v.boolean(),
    counter: v.optional(v.number()),
  },
  returns: signInResult,
  handler: async (ctx, args) => {
    const now = boundedNow(args.nowMs);
    const clientIp = optionalIp(args.clientIp);
    const keys = signInKeys(args.slug, args.email, clientIp);
    const gate = await gateForKeys(ctx, keys, now);
    if (!gate.allowed) {
      return { status: "locked" as const, betterAuthUserId: null, email: null, retryAt: gate.retryAt };
    }
    const loaded = await readyRecovery(ctx, args.slug);
    if (!loaded) {
      const company = await companyBySlug(ctx, args.slug);
      const active = Boolean(company && company.status === "active" && company.slug !== LOCAL_PREVIEW_SLUG);
      if (active && company) {
        const owner = await loadOwner(ctx, company);
        await recordFailures(
          ctx,
          keys,
          company._id,
          owner && activeOwner(company, owner) ? owner._id : undefined,
          "sign_in",
          now,
        );
      } else if (clientIp) {
        await recordFailures(ctx, [`owner-sign-in:ip:${clientIp}`], undefined, undefined, "sign_in", now);
      }
      return { status: "unavailable" as const, betterAuthUserId: null, email: null, retryAt: null };
    }
    if (
      !args.matched ||
      attemptEmail(args.email) !== loaded.row.email ||
      !totpCounterFresh(args.counter, loaded.row.totpLastCounter)
    ) {
      const retryAt = await recordFailures(ctx, keys, loaded.company._id, loaded.user._id, "sign_in", now);
      return { status: "mismatch" as const, betterAuthUserId: null, email: null, retryAt };
    }
    await ctx.db.patch(loaded.row._id, { totpVerifiedAt: now, totpLastCounter: args.counter, updatedAt: now });
    await clearKeys(ctx, keys);
    await auditOwner(
      ctx,
      {
        tenantId: loaded.company._id,
        actorUserId: loaded.user._id,
        action: "owner.recovery_signed_in",
        entityId: loaded.row._id,
        afterJson: JSON.stringify({ method: "owner_recovery" }),
      },
      [loaded.row.totpSecret ?? "", loaded.row.passwordHash ?? ""],
    );
    return {
      status: "ok" as const,
      betterAuthUserId: loaded.user.betterAuthUserId ?? null,
      email: loaded.row.email,
      retryAt: null,
    };
  },
});

async function readyRecovery(ctx: AccessCtx, slug: string) {
  const company = await companyBySlug(ctx, slug);
  if (!company || company.status !== "active" || company.slug === LOCAL_PREVIEW_SLUG) {
    return null;
  }
  const row = await recoveryForCompany(ctx, company._id);
  if (!recoveryReady(row) || !row || company.ownerUserId !== row.userId) {
    return null;
  }
  const user = await ctx.db.get(row.userId);
  if (!user || user.tenantId !== company._id || user.isArchived || !user.accountEnabled || !user.betterAuthUserId) {
    return null;
  }
  return { company, row, user };
}

async function gateForKeys(ctx: AccessCtx, keys: string[], now: number) {
  const retryAt = await lockedUntilForKeys(ctx, keys, now);
  return { allowed: retryAt === null, retryAt };
}

async function clearKeys(ctx: MutationCtx, keys: string[]) {
  for (const key of keys) {
    await clearAttemptWindow(ctx, key);
  }
}

async function recordFailures(
  ctx: MutationCtx,
  keys: string[],
  tenantId: Id<"tenants"> | undefined,
  actorUserId: Id<"users"> | undefined,
  kind: "sign_in" | "enrollment",
  now: number,
) {
  let retryAt: number | null = null;
  for (const key of keys) {
    const noted = await noteAllowedFailure(ctx, key, now);
    if (noted.until !== null && (retryAt === null || noted.until > retryAt)) {
      retryAt = noted.until;
    }
    if (noted.shouldAudit && tenantId && actorUserId) {
      const scope = key.includes(":ip:") ? "ip" : kind === "enrollment" ? "enrollment" : "email";
      await auditOwner(
        ctx,
        {
          tenantId,
          actorUserId,
          action: "owner.recovery_locked",
          entityId: tenantId,
          afterJson: JSON.stringify({ scope, retryAt: noted.until }),
        },
        [],
      );
    }
  }
  return retryAt;
}

async function clearRecovery(ctx: MutationCtx, row: Doc<"ownerRecovery">, now: number) {
  await ctx.db.patch(row._id, {
    passwordHash: undefined,
    passwordSetAt: undefined,
    totpSecret: undefined,
    totpLastCounter: undefined,
    totpEnrolled: false,
    totpVerifiedAt: undefined,
    disabledAt: now,
    updatedAt: now,
  });
}
