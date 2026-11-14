import type { Permission } from "@itam/shared";
import type { Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";

type Reader = QueryCtx | MutationCtx;

/** Active users in a company whose roles carry `permission` (for reminders and alerts). */
export async function usersWithPermission(ctx: Reader, tenantId: Id<"tenants">, permission: Permission) {
  const grants = await ctx.db
    .query("userRoleGrants")
    .withIndex("by_company", (q) => q.eq("tenantId", tenantId))
    .take(1000);
  const roleAllows = new Map<string, boolean>();
  const users = new Set<Id<"users">>();
  for (const grant of grants) {
    let allowed = roleAllows.get(grant.roleId);
    if (allowed === undefined) {
      const row = await ctx.db
        .query("rolePermissions")
        .withIndex("by_role_and_permission", (q) => q.eq("roleId", grant.roleId).eq("permission", permission))
        .first();
      allowed = Boolean(row);
      roleAllows.set(grant.roleId, allowed);
    }
    if (allowed) users.add(grant.userId);
  }
  const active: Array<Id<"users">> = [];
  for (const userId of users) {
    const user = await ctx.db.get(userId);
    if (user && user.tenantId === tenantId && !user.isArchived && user.accountEnabled) active.push(userId);
  }
  return active;
}
