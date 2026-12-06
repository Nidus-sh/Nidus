import { LOCAL_PREVIEW_SLUG, type RoleKey } from "@itam/shared";
import { v } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel";
import { mutation, query, type MutationCtx, type QueryCtx } from "./_generated/server";
import { writeAudit } from "./lib/audit";
import { authUserIsExclusive, isPendingAuthId, revokeAuthSessions } from "./lib/authCleanup";
import { changeUserDisplayName } from "./lib/displayName";
import { itamError } from "./lib/errors";
import { seedSystemRoles } from "./lib/seed";
import { companyBySlugUnsafe, requireReadyOperator } from "./platform";
import { roleKey } from "./validators";

/**
 * Operator view of one company's people: list users, change roles, and
 * deactivate or reactivate accounts. Every write is operator-only and audited
 * against the company with the operator as actor.
 */

type Ctx = QueryCtx | MutationCtx;

const USER_SCAN = 200;
const AUDIT_SCAN = 100;
/** Grants an operator may replace. Entra group grants stay owned by directory sync. */
const MANAGED_SOURCES = new Set(["direct", "signup_bootstrap", "local_dev"]);

async function companyFor(ctx: Ctx, slug: string) {
  const company = await companyBySlugUnsafe(ctx, slug);
  if (!company) {
    throw itamError("NOT_FOUND", "Company was not found.");
  }
  if (company.slug === LOCAL_PREVIEW_SLUG) {
    throw itamError("BAD_REQUEST", "The localhost preview company is not managed here.");
  }
  return company;
}

function rejectDeleting(company: Doc<"tenants">) {
  if (company.deletionStartedAt) {
    throw itamError("BAD_REQUEST", "This company is being deleted.");
  }
}

async function grantsWithRoles(ctx: Ctx, userId: Id<"users">) {
  const grants = await ctx.db
    .query("userRoleGrants")
    .withIndex("by_user", (q) => q.eq("userId", userId))
    .take(20);
  const rows: Array<{ grant: Doc<"userRoleGrants">; key: RoleKey }> = [];
  for (const grant of grants) {
    const role = await ctx.db.get(grant.roleId);
    if (role && !role.isArchived) {
      rows.push({ grant, key: role.key });
    }
  }
  return rows;
}

function activeUser(user: Doc<"users">) {
  return !user.isArchived && user.accountEnabled;
}

/** Active admins in the company other than `exceptUserId`. */
async function otherActiveAdmins(ctx: Ctx, tenantId: Id<"tenants">, exceptUserId: Id<"users">) {
  const users = await ctx.db
    .query("users")
    .withIndex("by_tenant", (q) => q.eq("tenantId", tenantId))
    .take(USER_SCAN);
  let count = 0;
  for (const user of users) {
    if (user._id === exceptUserId || !activeUser(user)) {
      continue;
    }
    const roles = await grantsWithRoles(ctx, user._id);
    if (roles.some((row) => row.key === "admin")) {
      count += 1;
    }
  }
  return count;
}

async function targetUser(ctx: Ctx, company: Doc<"tenants">, userId: Id<"users">) {
  const user = await ctx.db.get(userId);
  if (!user || user.tenantId !== company._id || user.isArchived) {
    throw itamError("NOT_FOUND", "That person was not found.");
  }
  return user;
}

export const listTenantUsers = query({
  args: { slug: v.string() },
  handler: async (ctx, args) => {
    await requireReadyOperator(ctx);
    const company = await companyFor(ctx, args.slug);
    const users = await ctx.db
      .query("users")
      .withIndex("by_tenant", (q) => q.eq("tenantId", company._id))
      .take(USER_SCAN);
    const rows = [];
    for (const user of users) {
      if (user.isArchived) {
        continue;
      }
      const roles = await grantsWithRoles(ctx, user._id);
      const cred = await ctx.db
        .query("companyCredentials")
        .withIndex("by_user", (q) => q.eq("userId", user._id))
        .unique();
      const methods: Array<"password" | "microsoft"> = [];
      if (cred && !cred.disabledAt) {
        methods.push("password");
      }
      if (user.entraObjectId) {
        methods.push("microsoft");
      }
      rows.push({
        id: user._id,
        displayName: user.displayName,
        email: user.email ?? null,
        roles: roles.map((row) => ({ key: row.key, source: row.grant.source })),
        lifecycle: user.lifecycle,
        accountEnabled: user.accountEnabled,
        isOwner: company.ownerUserId === user._id,
        signInMethods: methods,
        neverSignedIn: isPendingAuthId(user.betterAuthUserId),
        mustChangePassword: cred?.mustChangePassword === true,
        lastSignInAt: user.lastSignInAt ?? null,
        lastSyncAt: user.lastMembershipSyncAt ?? null,
        customName: user.displayNameEditedAt !== undefined,
        directoryDisplayName: user.directoryDisplayName ?? null,
        createdAt: user.createdAt,
      });
    }
    rows.sort((left, right) => {
      if (left.isOwner !== right.isOwner) {
        return left.isOwner ? -1 : 1;
      }
      return left.displayName.localeCompare(right.displayName);
    });
    return { users: rows, capped: users.length >= USER_SCAN };
  },
});

export const setTenantUserRole = mutation({
  args: { slug: v.string(), userId: v.id("users"), roleKey: v.union(roleKey, v.literal("none")) },
  handler: async (ctx, args) => {
    const { operator } = await requireReadyOperator(ctx);
    const company = await companyFor(ctx, args.slug);
    rejectDeleting(company);
    const target = await targetUser(ctx, company, args.userId);
    if (company.ownerUserId === target._id && args.roleKey !== "admin") {
      throw itamError("BAD_REQUEST", "The company owner must keep the Admin role. Transfer ownership first.");
    }
    const current = await grantsWithRoles(ctx, target._id);
    const managed = current.filter((row) => MANAGED_SOURCES.has(row.grant.source));
    const keptAdmin = current.some((row) => !MANAGED_SOURCES.has(row.grant.source) && row.key === "admin");
    const wasAdmin = current.some((row) => row.key === "admin");
    if (wasAdmin && args.roleKey !== "admin" && !keptAdmin && activeUser(target)) {
      if ((await otherActiveAdmins(ctx, company._id, target._id)) === 0) {
        throw itamError("BAD_REQUEST", "This is the company's last active Admin. Make someone else an Admin first.");
      }
    }
    for (const row of managed) {
      await ctx.db.delete(row.grant._id);
    }
    if (args.roleKey !== "none") {
      await seedSystemRoles(ctx);
      const role = await ctx.db
        .query("roles")
        .withIndex("by_key", (q) => q.eq("key", args.roleKey as RoleKey))
        .unique();
      if (!role) {
        throw itamError("MISCONFIGURED", "That role is not available.");
      }
      await ctx.db.insert("userRoleGrants", {
        tenantId: company._id,
        userId: target._id,
        roleId: role._id,
        source: "direct",
        locationScope: "all",
        grantedAt: Date.now(),
      });
    }
    await writeAudit(ctx, {
      tenantId: company._id,
      actorOperatorId: operator._id,
      action: "platform.user_role_changed",
      entityTable: "users",
      entityId: target._id,
      beforeJson: JSON.stringify({ roles: managed.map((row) => row.key) }),
      afterJson: JSON.stringify({ roleKey: args.roleKey, email: target.email ?? null }),
    });
    return { userId: target._id, roleKey: args.roleKey };
  },
});

/** Operator renames a company user. `null` returns an Entra user to their directory name. */
export const setTenantUserDisplayName = mutation({
  args: { slug: v.string(), userId: v.id("users"), displayName: v.union(v.string(), v.null()) },
  handler: async (ctx, args) => {
    const { operator } = await requireReadyOperator(ctx);
    const company = await companyFor(ctx, args.slug);
    rejectDeleting(company);
    const target = await targetUser(ctx, company, args.userId);
    return await changeUserDisplayName(ctx, target, args.displayName, { kind: "operator", operatorId: operator._id });
  },
});

export const setTenantUserActive = mutation({
  args: { slug: v.string(), userId: v.id("users"), active: v.boolean() },
  handler: async (ctx, args) => {
    const { operator } = await requireReadyOperator(ctx);
    const company = await companyFor(ctx, args.slug);
    rejectDeleting(company);
    const target = await targetUser(ctx, company, args.userId);
    if (target.accountEnabled === args.active) {
      return { userId: target._id, active: args.active };
    }
    if (!args.active) {
      if (company.ownerUserId === target._id) {
        throw itamError("BAD_REQUEST", "The company owner cannot be deactivated. Transfer ownership first.");
      }
      const roles = await grantsWithRoles(ctx, target._id);
      if (roles.some((row) => row.key === "admin") && (await otherActiveAdmins(ctx, company._id, target._id)) === 0) {
        throw itamError("BAD_REQUEST", "This is the company's last active Admin and cannot be deactivated.");
      }
    }
    await ctx.db.patch(target._id, { accountEnabled: args.active, updatedAt: Date.now() });
    if (!args.active && (await authUserIsExclusive(ctx, target.betterAuthUserId, target._id))) {
      await revokeAuthSessions(ctx, target.betterAuthUserId);
    }
    await writeAudit(ctx, {
      tenantId: company._id,
      actorOperatorId: operator._id,
      action: args.active ? "platform.user_reactivated" : "platform.user_deactivated",
      entityTable: "users",
      entityId: target._id,
      afterJson: JSON.stringify({ accountEnabled: args.active, email: target.email ?? null }),
    });
    return { userId: target._id, active: args.active };
  },
});

function safeSummary(value: string | undefined) {
  if (!value) {
    return null;
  }
  const lower = value.toLowerCase();
  if (lower.includes("secret") || lower.includes("password") || lower.includes("totp") || lower.includes("hash")) {
    return null;
  }
  return value.length > 300 ? `${value.slice(0, 300)}…` : value;
}

/** Operator actions taken on this company, newest first. */
export const tenantAudit = query({
  args: { slug: v.string() },
  handler: async (ctx, args) => {
    await requireReadyOperator(ctx);
    const company = await companyFor(ctx, args.slug);
    const scanned = await ctx.db
      .query("auditEvents")
      .withIndex("by_company_and_created", (q) => q.eq("tenantId", company._id))
      .order("desc")
      .take(AUDIT_SCAN);
    const events = [];
    for (const event of scanned) {
      if (!event.actorOperatorId) {
        continue;
      }
      const actor = await ctx.db.get(event.actorOperatorId);
      events.push({
        id: event._id,
        action: event.action,
        createdAt: event.createdAt,
        actor: actor?.displayName ?? "Operator",
        entityTable: event.entityTable,
        summary: safeSummary(event.afterJson),
      });
      if (events.length >= 25) {
        break;
      }
    }
    return { events };
  },
});
