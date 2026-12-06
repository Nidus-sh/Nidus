import {
  effectiveFeatures,
  featuresAllowedByPlan,
  permissionsForFeatures,
  isPermission,
  ROLE_DETAILS,
  type Permission,
  type RoleKey,
} from "@itam/shared";
import type { Doc } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import { sessionIsLive } from "./authCleanup";
import { entitlementsForTenant } from "./billing";
import { itamError } from "./errors";

type AccessCtx = QueryCtx | MutationCtx;

export type AccessSnapshot = {
  user: Doc<"users"> | null;
  roles: Array<{ key: RoleKey; name: string }>;
  permissions: Permission[];
};

export async function loadAccess(ctx: AccessCtx): Promise<AccessSnapshot | null> {
  const identity = await ctx.auth.getUserIdentity();
  if (!identity) {
    return null;
  }
  // A revoked session (password change, deactivation) ends here, not when
  // its JWT expires.
  if (!(await sessionIsLive(ctx, identity))) {
    return null;
  }

  const user = await ctx.db
    .query("users")
    .withIndex("by_better_auth_user_id", (q) =>
      q.eq("betterAuthUserId", identity.subject),
    )
    .unique();

  // Operator-deactivated users keep their row but lose every grant.
  if (!user || user.isArchived || !user.accountEnabled) {
    return { user: null, roles: [], permissions: [] };
  }

  return { user, ...(await grantsForUser(ctx, user)) };
}

/**
 * A person's roles and permissions from their grants, without a session.
 * Background work that runs as someone (scheduled reports) uses this to
 * check they still hold what the work needs.
 */
export async function grantsForUser(ctx: AccessCtx, user: Doc<"users">) {
  if (user.isArchived || !user.accountEnabled) {
    return { roles: [] as Array<{ key: RoleKey; name: string }>, permissions: [] as Permission[] };
  }
  const grants = await ctx.db
    .query("userRoleGrants")
    .withIndex("by_user", (q) => q.eq("userId", user._id))
    .take(20);

  const roles: Array<{ key: RoleKey; name: string }> = [];
  const permissions = new Set<Permission>();

  for (const grant of grants) {
    const role = await ctx.db.get(grant.roleId);
    if (!role || role.isArchived) {
      continue;
    }
    roles.push({ key: role.key, name: role.name || ROLE_DETAILS[role.key].name });
    const rows = await ctx.db
      .query("rolePermissions")
      .withIndex("by_role", (q) => q.eq("roleId", role._id))
      .take(40);
    for (const row of rows) {
      if (isPermission(row.permission)) {
        permissions.add(row.permission);
      }
    }
  }

  // A company module that is off takes its permissions away from everyone (#86).
  const modules = await ctx.db
    .query("companyModules")
    .withIndex("by_tenant", (q) => q.eq("tenantId", user.tenantId))
    .unique();
  const switched = effectiveFeatures(modules?.enabled, modules?.disabled);
  // Modules the plan leaves out take their permissions too (#97).
  const entitlements = await entitlementsForTenant(ctx, user.tenantId);
  const features = entitlements ? featuresAllowedByPlan(switched, entitlements) : switched;
  return { roles, permissions: permissionsForFeatures([...permissions], features) };
}

/**
 * True while the user still holds an operator-issued temporary password.
 * DECISIONS.md (Temporary owner passwords): nothing but the password change
 * works until then.
 */
export async function passwordChangeRequired(ctx: AccessCtx, user: Doc<"users">) {
  const cred = await ctx.db
    .query("companyCredentials")
    .withIndex("by_user", (q) => q.eq("userId", user._id))
    .unique();
  return Boolean(cred && !cred.disabledAt && cred.mustChangePassword);
}

export async function requireActor(ctx: AccessCtx) {
  const access = await loadAccess(ctx);
  if (!access?.user) {
    throw itamError("UNAUTHENTICATED", "Sign in required.");
  }
  const company = await ctx.db.get(access.user.tenantId);
  if (!company || company.status !== "active") {
    throw itamError("FORBIDDEN", "This company is suspended.");
  }
  if (await passwordChangeRequired(ctx, access.user)) {
    throw itamError("PASSWORD_CHANGE_REQUIRED", "Choose a new password before continuing.");
  }
  return { ...access, user: access.user, company };
}

export async function requirePermission(ctx: AccessCtx, permission: Permission) {
  const actor = await requireActor(ctx);
  if (!actor.permissions.includes(permission)) {
    throw itamError("FORBIDDEN", `Missing permission ${permission}.`);
  }
  return actor;
}

export async function requireAnyPermission(ctx: AccessCtx, permissions: Permission[]) {
  const actor = await requireActor(ctx);
  if (!permissions.some((permission) => actor.permissions.includes(permission))) {
    throw itamError("FORBIDDEN", `Missing permission ${permissions.join(" or ")}.`);
  }
  return actor;
}
