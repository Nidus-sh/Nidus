import {
  isPermission,
  ROLE_DETAILS,
  type Permission,
  type RoleKey,
} from "@itam/shared";
import type { Doc } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";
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

  const user = await ctx.db
    .query("users")
    .withIndex("by_better_auth_user_id", (q) =>
      q.eq("betterAuthUserId", identity.subject),
    )
    .unique();

  if (!user || user.isArchived) {
    return { user: null, roles: [], permissions: [] };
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

  return { user, roles, permissions: [...permissions] };
}

export async function requirePermission(ctx: AccessCtx, permission: Permission) {
  const access = await loadAccess(ctx);
  if (!access?.user) {
    throw itamError("UNAUTHENTICATED", "Sign in required.");
  }
  if (!access.permissions.includes(permission)) {
    throw itamError("FORBIDDEN", `Missing permission ${permission}.`);
  }
  return { ...access, user: access.user };
}
