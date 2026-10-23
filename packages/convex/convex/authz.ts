import {
  isEntraGuid,
  isOrganizationTenantId,
  LIST_CAP,
  LOCAL_DEV_ADMIN_EMAIL,
  LOCAL_DEV_ADMIN_NAME,
  ROLE_DETAILS,
  type Permission,
} from "@itam/shared";
import { v } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel";
import { internalMutation, mutation, query } from "./_generated/server";
import { loadAccess, requirePermission } from "./lib/access";
import { writeAudit } from "./lib/audit";
import { itamError } from "./lib/errors";
import {
  recomputeUsersInGroup,
  replaceEntraAccess,
  requireConfiguredTenant,
} from "./lib/grants";
import { isLocalAdminEmail, localDevBypassEnabled } from "./lib/localDevBypass";
import { seedSystemRoles } from "./lib/seed";
import { membershipSource, roleKey } from "./validators";

const directoryUserArgs = {
  betterAuthUserId: v.string(),
  entraObjectId: v.string(),
  entraTenantId: v.string(),
  displayName: v.string(),
  email: v.optional(v.string()),
  userPrincipalName: v.optional(v.string()),
  groupIds: v.array(v.string()),
  source: membershipSource,
};

export const ensureSystemRoles = mutation({
  args: {},
  handler: async (ctx) => {
    const existing = await ctx.db.query("roles").take(1);
    if (existing.length > 0) {
      await requirePermission(ctx, "admin.access");
    }
    return await seedSystemRoles(ctx);
  },
});

export const getMyAccess = query({
  args: {},
  handler: async (ctx) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) {
      return {
        status: "signed_out" as const,
        user: null,
        roles: [],
        permissions: [] as Permission[],
      };
    }

    const access = await loadAccess(ctx);
    const user = access?.user ?? null;
    const permissions = access?.permissions ?? [];
    const roles = access?.roles ?? [];
    let status: "pending" | "denied" | "allowed" = "denied";
    if (!user) {
      status = "pending";
    } else if (!user.lastMembershipSyncAt && !user.membershipSyncError) {
      status = "pending";
    } else if (permissions.length > 0) {
      status = "allowed";
    }

    return {
      status,
      user: user
        ? {
            id: user._id,
            displayName: user.displayName,
            email: user.email ?? null,
            entraObjectId: user.entraObjectId ?? null,
            membershipSyncError: user.membershipSyncError ?? null,
            lastMembershipSyncAt: user.lastMembershipSyncAt ?? null,
          }
        : null,
      roles,
      permissions,
    };
  },
});

export const listRoleCatalog = query({
  args: {},
  handler: async (ctx) => {
    await requirePermission(ctx, "admin.access");
    const roles = await ctx.db.query("roles").take(20);
    const catalog = [];
    for (const role of roles) {
      const permissions = await ctx.db
        .query("rolePermissions")
        .withIndex("by_role", (q) => q.eq("roleId", role._id))
        .take(40);
      catalog.push({
        key: role.key,
        name: role.name,
        description: role.description || ROLE_DETAILS[role.key].description,
        permissions: permissions.map((row) => row.permission),
      });
    }
    catalog.sort((left, right) => left.name.localeCompare(right.name));
    return catalog;
  },
});

export const listGroupMappings = query({
  args: {},
  handler: async (ctx) => {
    await requirePermission(ctx, "admin.access");
    const rows = await ctx.db.query("entraGroupRoleMappings").take(LIST_CAP + 1);
    const capped = rows.length > LIST_CAP;
    const mappings = [];
    for (const row of rows.slice(0, LIST_CAP)) {
      const role = await ctx.db.get(row.roleId);
      mappings.push({
        id: row._id,
        entraTenantId: row.entraTenantId,
        entraGroupObjectId: row.entraGroupObjectId,
        roleKey: role?.key ?? null,
        roleName: role?.name ?? "Unknown role",
        displayLabel: row.displayLabel ?? null,
      });
    }
    return { mappings, capped };
  },
});

export const upsertGroupMapping = mutation({
  args: {
    entraGroupObjectId: v.string(),
    roleKey,
    displayLabel: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const access = await requirePermission(ctx, "admin.access");
    const tenantId = await requireConfiguredTenant(ctx);
    const groupId = args.entraGroupObjectId.trim();
    if (!isEntraGuid(groupId)) {
      throw itamError(
        "BAD_REQUEST",
        "Entra group mappings use the group's object ID, not its name.",
      );
    }
    const label = args.displayLabel?.trim();
    if (label && label.length > 120) {
      throw itamError("BAD_REQUEST", "Display label must be 120 characters or fewer.");
    }

    await seedSystemRoles(ctx);
    const role = await ctx.db
      .query("roles")
      .withIndex("by_key", (q) => q.eq("key", args.roleKey))
      .unique();
    if (!role) {
      throw itamError("MISCONFIGURED", "That role is not available.");
    }

    const existing = await ctx.db
      .query("entraGroupRoleMappings")
      .withIndex("by_tenant_and_group", (q) =>
        q.eq("entraTenantId", tenantId).eq("entraGroupObjectId", groupId),
      )
      .take(10);
    const match = existing.find((row) => row.roleId === role._id);
    const now = Date.now();
    let mappingId: Id<"entraGroupRoleMappings">;
    if (match) {
      await ctx.db.patch(match._id, {
        displayLabel: label || undefined,
        updatedAt: now,
      });
      mappingId = match._id;
    } else {
      mappingId = await ctx.db.insert("entraGroupRoleMappings", {
        entraTenantId: tenantId,
        entraGroupObjectId: groupId,
        roleId: role._id,
        ...(label ? { displayLabel: label } : {}),
        createdByUserId: access.user._id,
        createdAt: now,
        updatedAt: now,
      });
    }

    const recomputed = await recomputeUsersInGroup(ctx, groupId);
    await writeAudit(ctx, {
      actorUserId: access.user._id,
      action: "admin.group_mapping_upserted",
      entityTable: "entraGroupRoleMappings",
      entityId: mappingId,
      afterJson: JSON.stringify({
        entraTenantId: tenantId,
        entraGroupObjectId: groupId,
        roleKey: role.key,
        displayLabel: label ?? null,
        recomputedUsers: recomputed,
      }),
    });
    return { mappingId };
  },
});

export const removeGroupMapping = mutation({
  args: { mappingId: v.id("entraGroupRoleMappings") },
  handler: async (ctx, args) => {
    const access = await requirePermission(ctx, "admin.access");
    const mapping = await ctx.db.get(args.mappingId);
    if (!mapping) {
      throw itamError("BAD_REQUEST", "That group mapping no longer exists.");
    }
    const role = await ctx.db.get(mapping.roleId);
    await ctx.db.delete(mapping._id);
    const recomputed = await recomputeUsersInGroup(ctx, mapping.entraGroupObjectId);
    await writeAudit(ctx, {
      actorUserId: access.user._id,
      action: "admin.group_mapping_removed",
      entityTable: "entraGroupRoleMappings",
      entityId: mapping._id,
      beforeJson: JSON.stringify({
        entraGroupObjectId: mapping.entraGroupObjectId,
        roleKey: role?.key ?? null,
      }),
      metadataJson: JSON.stringify({ recomputedUsers: recomputed }),
    });
    return { removed: true };
  },
});

export const ensureLocalAdmin = internalMutation({
  args: {
    betterAuthUserId: v.string(),
    email: v.string(),
  },
  handler: async (ctx, args) => {
    if (!localDevBypassEnabled()) {
      throw itamError(
        "FORBIDDEN",
        "Local preview sign-in is off. Set ITAM_LOCAL_DEV_BYPASS=true and a localhost SITE_URL.",
      );
    }
    if (!isLocalAdminEmail(args.email)) {
      throw itamError("FORBIDDEN", "Local preview access is only the fixed admin account.");
    }
    const betterAuthUserId = args.betterAuthUserId.trim();
    if (!betterAuthUserId) {
      throw itamError("BAD_REQUEST", "Local preview sign-in is missing a session id.");
    }

    await seedSystemRoles(ctx);
    const admin = await ctx.db
      .query("roles")
      .withIndex("by_key", (q) => q.eq("key", "admin"))
      .unique();
    if (!admin) {
      throw itamError("MISCONFIGURED", "The Admin role is not available.");
    }

    const now = Date.now();
    let user = await ctx.db
      .query("users")
      .withIndex("by_better_auth_user_id", (q) => q.eq("betterAuthUserId", betterAuthUserId))
      .unique();
    const created = !user;
    if (!user) {
      const userId = await ctx.db.insert("users", {
        betterAuthUserId,
        email: LOCAL_DEV_ADMIN_EMAIL,
        displayName: LOCAL_DEV_ADMIN_NAME,
        lifecycle: "active",
        accountEnabled: true,
        isArchived: false,
        lastMembershipSyncAt: now,
        createdAt: now,
        updatedAt: now,
      });
      user = await ctx.db.get(userId);
    } else {
      await ctx.db.patch(user._id, {
        email: LOCAL_DEV_ADMIN_EMAIL,
        displayName: LOCAL_DEV_ADMIN_NAME,
        lifecycle: "active",
        accountEnabled: true,
        isArchived: false,
        lastMembershipSyncAt: now,
        updatedAt: now,
      });
      user = await ctx.db.get(user._id);
    }
    if (!user) {
      throw itamError("BAD_REQUEST", "The local preview admin could not be saved.");
    }
    const savedUser = user;

    const grants = await ctx.db
      .query("userRoleGrants")
      .withIndex("by_user_and_role", (q) => q.eq("userId", savedUser._id).eq("roleId", admin._id))
      .take(5);
    const hasLocalGrant = grants.some((grant) => grant.source === "local_dev");
    if (!hasLocalGrant) {
      await ctx.db.insert("userRoleGrants", {
        userId: savedUser._id,
        roleId: admin._id,
        source: "local_dev",
        locationScope: "all",
        grantedAt: now,
      });
    }

    if (created || !hasLocalGrant) {
      await writeAudit(ctx, {
        actorUserId: savedUser._id,
        action: "auth.local_dev_admin_ensured",
        entityTable: "users",
        entityId: savedUser._id,
        metadataJson: JSON.stringify({
          email: LOCAL_DEV_ADMIN_EMAIL,
          roleKey: "admin",
          source: "local_dev",
        }),
      });
    }

    return { userId: savedUser._id, roleCount: 1 };
  },
});

export const applyDirectorySync = internalMutation({
  args: directoryUserArgs,
  handler: async (ctx, args) => {
    if (!isEntraGuid(args.entraObjectId) || !isOrganizationTenantId(args.entraTenantId)) {
      throw itamError("BAD_REQUEST", "Directory sync requires a tenant GUID and an Entra object ID.");
    }
    const configuredTenant = await requireConfiguredTenant(ctx);
    if (args.entraTenantId.toLowerCase() !== configuredTenant.toLowerCase()) {
      throw itamError("FORBIDDEN", "Directory sync tenant does not match this deployment.");
    }
    if (args.groupIds.length > 500) {
      throw itamError("BAD_REQUEST", "Directory sync received too many groups.");
    }
    const groupIds = args.groupIds.filter((groupId) => isEntraGuid(groupId));
    await seedSystemRoles(ctx);
    const user = await upsertDirectoryUser(ctx, args);
    const result = await replaceEntraAccess(ctx, user._id, groupIds, args.source);
    await ctx.db.patch(user._id, {
      lastMembershipSyncAt: Date.now(),
      updatedAt: Date.now(),
    });
    return { userId: user._id, roleCount: result.roleCount };
  },
});

export const recordDirectoryFailure = internalMutation({
  args: {
    betterAuthUserId: v.string(),
    displayName: v.optional(v.string()),
    email: v.optional(v.string()),
    message: v.string(),
    revoke: v.boolean(),
  },
  handler: async (ctx, args) => {
    const now = Date.now();
    let user = await ctx.db
      .query("users")
      .withIndex("by_better_auth_user_id", (q) =>
        q.eq("betterAuthUserId", args.betterAuthUserId),
      )
      .unique();
    if (!user) {
      const userId = await ctx.db.insert("users", {
        betterAuthUserId: args.betterAuthUserId,
        displayName: args.displayName?.trim() || "Entra user",
        ...(args.email ? { email: args.email } : {}),
        lifecycle: "active",
        accountEnabled: true,
        isArchived: false,
        membershipSyncError: args.message,
        lastMembershipSyncAt: now,
        createdAt: now,
        updatedAt: now,
      });
      user = await ctx.db.get(userId);
    } else {
      await ctx.db.patch(user._id, {
        displayName: args.displayName?.trim() || user.displayName,
        membershipSyncError: args.message,
        lastMembershipSyncAt: now,
        updatedAt: now,
      });
    }
    if (user && args.revoke) {
      await replaceEntraAccess(ctx, user._id, [], "graph");
    }
    if (user) {
      await writeAudit(ctx, {
        actorUserId: user._id,
        action: args.revoke ? "auth.tenant_rejected" : "auth.membership_refresh_failed",
        entityTable: "users",
        entityId: user._id,
        metadataJson: JSON.stringify({ message: args.message }),
      });
    }
    return { recorded: true };
  },
});

async function upsertDirectoryUser(
  ctx: Parameters<typeof seedSystemRoles>[0],
  args: {
    betterAuthUserId: string;
    entraObjectId: string;
    entraTenantId: string;
    displayName: string;
    email?: string;
    userPrincipalName?: string;
  },
): Promise<Doc<"users">> {
  const now = Date.now();
  const byObject = await ctx.db
    .query("users")
    .withIndex("by_entra_object_id", (q) => q.eq("entraObjectId", args.entraObjectId))
    .unique();
  const byAuth = await ctx.db
    .query("users")
    .withIndex("by_better_auth_user_id", (q) =>
      q.eq("betterAuthUserId", args.betterAuthUserId),
    )
    .unique();

  if (byObject && byAuth && byObject._id !== byAuth._id) {
    throw itamError(
      "BAD_REQUEST",
      "This Entra object ID is already linked to a different sign-in.",
    );
  }

  const profile = {
    betterAuthUserId: args.betterAuthUserId,
    entraObjectId: args.entraObjectId,
    entraTenantId: args.entraTenantId,
    displayName: args.displayName.trim() || "Entra user",
    ...(args.email ? { email: args.email } : {}),
    ...(args.userPrincipalName ? { userPrincipalName: args.userPrincipalName } : {}),
    membershipSyncError: undefined,
    updatedAt: now,
  };

  const existing = byObject ?? byAuth;
  if (existing) {
    await ctx.db.patch(existing._id, profile);
    const updated = await ctx.db.get(existing._id);
    if (!updated) {
      throw itamError("BAD_REQUEST", "The directory user disappeared during sync.");
    }
    return updated;
  }

  const userId = await ctx.db.insert("users", {
    ...profile,
    lifecycle: "active",
    accountEnabled: true,
    isArchived: false,
    createdAt: now,
  });
  const created = await ctx.db.get(userId);
  if (!created) {
    throw itamError("BAD_REQUEST", "The directory user could not be saved.");
  }
  return created;
}
