import { DIRECTORY_GROUP_CAP } from "@itam/shared";
import type { Id } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";
import { writeAudit } from "./audit";
import { resolveOrganizationTenant } from "./entraSettings";
import { itamError } from "./errors";

export async function requireConfiguredTenant(ctx: MutationCtx) {
  const tenant = await resolveOrganizationTenant(ctx);
  if (tenant.status === "ready") {
    return tenant.tenantId;
  }
  if (tenant.status === "invalid") {
    throw itamError(
      "MISCONFIGURED",
      "Saved Entra settings are invalid. Correct them in Entra sign-in settings.",
    );
  }
  throw itamError(
    "MISCONFIGURED",
    "Set the organization tenant in Entra sign-in settings. MICROSOFT_TENANT_ID is only used until an admin saves settings.",
  );
}

export async function groupIdsForUser(ctx: MutationCtx, userId: Id<"users">) {
  const memberships = await ctx.db
    .query("userGroupMemberships")
    .withIndex("by_user", (q) => q.eq("userId", userId))
    .take(DIRECTORY_GROUP_CAP);
  return memberships.map((membership) => membership.entraGroupObjectId);
}

export async function replaceEntraAccess(
  ctx: MutationCtx,
  userId: Id<"users">,
  groupIds: string[],
  source: "graph" | "token",
) {
  const tenantId = await requireConfiguredTenant(ctx);
  const now = Date.now();
  const desired = new Map<Id<"roles">, string>();

  for (const groupId of groupIds) {
    const mappings = await ctx.db
      .query("entraGroupRoleMappings")
      .withIndex("by_tenant_and_group", (q) =>
        q.eq("entraTenantId", tenantId).eq("entraGroupObjectId", groupId),
      )
      .take(10);
    for (const mapping of mappings) {
      if (!desired.has(mapping.roleId)) {
        desired.set(mapping.roleId, groupId);
      }
    }
  }

  const existingGrants = await ctx.db
    .query("userRoleGrants")
    .withIndex("by_user", (q) => q.eq("userId", userId))
    .take(20);
  const existingRoleIds = existingGrants
    .filter((grant) => grant.source === "entra_group")
    .map((grant) => grant.roleId);
  const grantsChanged =
    existingRoleIds.length !== desired.size ||
    existingRoleIds.some((roleId) => !desired.has(roleId));

  const existingMemberships = await ctx.db
    .query("userGroupMemberships")
    .withIndex("by_user", (q) => q.eq("userId", userId))
    .take(DIRECTORY_GROUP_CAP);
  const existingGroupIds = new Set(
    existingMemberships.map((membership) => membership.entraGroupObjectId),
  );
  const membershipsChanged =
    existingGroupIds.size !== groupIds.length ||
    groupIds.some((groupId) => !existingGroupIds.has(groupId));

  if (membershipsChanged) {
    for (const membership of existingMemberships) {
      await ctx.db.delete(membership._id);
    }
    for (const groupId of groupIds) {
      await ctx.db.insert("userGroupMemberships", {
        userId,
        entraTenantId: tenantId,
        entraGroupObjectId: groupId,
        source,
        observedAt: now,
      });
    }
  }

  if (grantsChanged) {
    for (const grant of existingGrants) {
      if (grant.source === "entra_group") {
        await ctx.db.delete(grant._id);
      }
    }
    for (const [roleId, groupId] of desired) {
      await ctx.db.insert("userRoleGrants", {
        userId,
        roleId,
        source: "entra_group",
        entraGroupObjectId: groupId,
        locationScope: "all",
        grantedAt: now,
      });
    }
    await writeAudit(ctx, {
      actorUserId: userId,
      action: "auth.grants_replaced",
      entityTable: "users",
      entityId: userId,
      metadataJson: JSON.stringify({
        groupCount: groupIds.length,
        roleCount: desired.size,
        source,
      }),
    });
  }

  return { grantsChanged, roleCount: desired.size };
}

export async function recomputeUsersInGroup(
  ctx: MutationCtx,
  groupId: string,
) {
  const memberships = await ctx.db
    .query("userGroupMemberships")
    .withIndex("by_group", (q) => q.eq("entraGroupObjectId", groupId))
    .take(DIRECTORY_GROUP_CAP);
  const userIds = [...new Set(memberships.map((membership) => membership.userId))];
  for (const userId of userIds) {
    const groupIds = await groupIdsForUser(ctx, userId);
    const membership = memberships.find((row) => row.userId === userId);
    await replaceEntraAccess(
      ctx,
      userId,
      groupIds,
      membership?.source ?? "graph",
    );
  }
  return userIds.length;
}
