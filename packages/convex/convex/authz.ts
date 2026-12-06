import { appearanceFor } from "./lib/appearance";
import { linkDirectoryPersonToUser } from "./lib/directoryPeople";
import {
  effectiveTimeZone,
  isEntraGuid,
  isOrganizationTenantId,
  LIST_CAP,
  LOCAL_DEV_ADMIN_EMAIL,
  LOCAL_DEV_ADMIN_NAME,
  LOCAL_PREVIEW_SLUG,
  ROLE_DETAILS,
  type Permission,
} from "@itam/shared";
import { v } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel";
import { internalMutation, mutation, query, type MutationCtx, type QueryCtx } from "./_generated/server";
import { loadAccess, passwordChangeRequired, requirePermission } from "./lib/access";
import { writeAudit } from "./lib/audit";
import { sessionIsLive } from "./lib/authCleanup";
import { assertCanAddUser } from "./lib/billing";
import { itamError } from "./lib/errors";
import { companyByDirectory, ensureDirectoryCompany, ensurePreviewCompany, brandingFor, isDemoCompany } from "./lib/company";
import {
  recomputeUsersInGroup,
  replaceEntraAccess,
  requireCompanyDirectory,
} from "./lib/grants";
import { readEnvTenantId } from "./lib/entraSettings";
import { isLocalAdminEmail, localDevBypassEnabled } from "./lib/localDevBypass";
import { assertNotPlatformOperator } from "./lib/platformAuth";
import { loadLocationScope } from "./lib/locationScope";
import { seedSystemRoles } from "./lib/seed";
import { ssoAddonEnabled as resolveSsoAddonEnabled } from "./lib/sso";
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

/**
 * Deploy step: inserts role permission rows a release added to the matrix
 * (e.g. projects.read in #87). Idempotent; never removes a row. Internal, so
 * only a deploy key can run it.
 */
export const reseedRoles = internalMutation({
  args: {},
  handler: async (ctx) => {
    const existing = await ctx.db.query("roles").take(1);
    if (existing.length === 0) return { insertedRoles: 0, insertedPermissions: 0, bootstrapMapped: false };
    return await seedSystemRoles(ctx);
  },
});

export const getMyAccess = query({
  args: {},
  handler: async (ctx) => {
    const identity = await ctx.auth.getUserIdentity();
    // The JWT outlives its session by up to 15 minutes; a revoked session is
    // signed out now, and `sessionRevoked` tells the client to drop its cookie.
    const sessionRevoked = identity ? !(await sessionIsLive(ctx, identity)) : false;
    if (!identity || sessionRevoked) {
      return {
        status: "signed_out" as const,
        user: null,
        roles: [],
        permissions: [] as Permission[],
        mustChangePassword: false,
        appearance: null,
        sessionRevoked,
      };
    }

    const access = await loadAccess(ctx);
    const user = access?.user ?? null;
    const permissions = access?.permissions ?? [];
    const roles = access?.roles ?? [];
    let status: "pending" | "denied" | "allowed" | "password_change_required" = "denied";
    const mustChangePassword = user ? await passwordChangeRequired(ctx, user) : false;
    if (!user) {
      status = "pending";
    } else if (!user.lastMembershipSyncAt && !user.membershipSyncError) {
      status = "pending";
    } else if (mustChangePassword) {
      // Checked before "allowed" so clients skip every gated query until the
      // temporary password is replaced. The server enforces it in requireActor.
      status = "password_change_required";
    } else if (permissions.length > 0) {
      status = "allowed";
    }

    const company = user ? await ctx.db.get(user.tenantId) : null;
    if (company && company.status === "archived") {
      // An archived company may have released its subdomain to someone else,
      // so never hand its old branding or identity back to a stale session.
      return {
        status: "denied" as const,
        user: null,
        company: null,
        roles: [],
        permissions: [] as Permission[],
        mustChangePassword: false,
        appearance: null,
      };
    }
    return {
      status,
      user: user
        ? {
            id: user._id,
            displayName: user.displayName,
            customName: user.displayNameEditedAt !== undefined,
            directoryDisplayName: user.directoryDisplayName ?? null,
            email: user.email ?? null,
            entraObjectId: user.entraObjectId ?? null,
            membershipSyncError: user.membershipSyncError ?? null,
            lastMembershipSyncAt: user.lastMembershipSyncAt ?? null,
          }
        : null,
      company: company
        ? {
            ...(await brandingFor(ctx, company)),
            ssoAddonEnabled: resolveSsoAddonEnabled(company),
            timeZone: effectiveTimeZone(company.timeZone),
          }
        : null,
      appearance: user && company ? await appearanceFor(ctx, user._id, company._id) : null,
      roles: mustChangePassword ? [] : roles,
      permissions: mustChangePassword ? ([] as Permission[]) : permissions,
      mustChangePassword,
      /** The shared public demo user: clients show the demo banner, tour and "Exit demo". The App Review company (appReview.ts) is a normal company. */
      demo: company ? isDemoCompany(company) : false,
      /** Null means every location. Otherwise the locations an admin limited this person to (#66). */
      locationScope: user && !mustChangePassword ? await scopePaths(ctx, user, permissions) : null,
    };
  },
});

async function scopePaths(ctx: QueryCtx, user: Doc<"users">, permissions: Permission[]) {
  const scope = await loadLocationScope(ctx, { user, permissions });
  if (scope.all) return null;
  const locations: Array<{ name: string; path: string }> = [];
  for (const id of scope.rootIds) {
    const location = await ctx.db.get(id);
    if (location && location.tenantId === user.tenantId) locations.push({ name: location.name, path: location.path });
  }
  return { locations: locations.sort((left, right) => left.path.localeCompare(right.path)) };
}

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
    const access = await requirePermission(ctx, "admin.access");
    const rows = await ctx.db
      .query("entraGroupRoleMappings")
      .withIndex("by_company", (q) => q.eq("tenantId", access.user.tenantId))
      .take(LIST_CAP + 1);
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
    const directoryId = requireCompanyDirectory(access.company);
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
      .withIndex("by_company_and_group", (q) =>
        q.eq("tenantId", access.user.tenantId).eq("entraGroupObjectId", groupId),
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
        tenantId: access.user.tenantId,
        entraTenantId: directoryId,
        entraGroupObjectId: groupId,
        roleId: role._id,
        ...(label ? { displayLabel: label } : {}),
        createdByUserId: access.user._id,
        createdAt: now,
        updatedAt: now,
      });
    }

    const recomputed = await recomputeUsersInGroup(ctx, access.user.tenantId, groupId);
    await writeAudit(ctx, {
      tenantId: access.user.tenantId,
      actorUserId: access.user._id,
      action: "admin.group_mapping_upserted",
      entityTable: "entraGroupRoleMappings",
      entityId: mappingId,
      afterJson: JSON.stringify({
        entraTenantId: directoryId,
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
    if (!mapping || mapping.tenantId !== access.user.tenantId) {
      throw itamError("NOT_FOUND", "That group mapping no longer exists.");
    }
    const role = await ctx.db.get(mapping.roleId);
    await ctx.db.delete(mapping._id);
    const recomputed = await recomputeUsersInGroup(ctx, access.user.tenantId, mapping.entraGroupObjectId);
    await writeAudit(ctx, {
      tenantId: access.user.tenantId,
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
    await assertNotPlatformOperator(ctx, {
      betterAuthUserId: args.betterAuthUserId,
      email: args.email,
    });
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
    const company = await ensurePreviewCompany(ctx);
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
        tenantId: company._id,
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
      if (user.tenantId !== company._id) {
        throw itamError("FORBIDDEN", "This sign-in already belongs to another company.");
      }
      await ctx.db.patch(user._id, {
        email: LOCAL_DEV_ADMIN_EMAIL,
        displayName: user.displayNameEditedAt !== undefined ? user.displayName : LOCAL_DEV_ADMIN_NAME,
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
        tenantId: company._id,
        userId: savedUser._id,
        roleId: admin._id,
        source: "local_dev",
        locationScope: "all",
        grantedAt: now,
      });
    }

    if (created || !hasLocalGrant) {
      await writeAudit(ctx, {
        tenantId: company._id,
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
    await assertNotPlatformOperator(ctx, {
      betterAuthUserId: args.betterAuthUserId,
      email: args.email,
    });
    if (!isEntraGuid(args.entraObjectId) || !isOrganizationTenantId(args.entraTenantId)) {
      throw itamError("BAD_REQUEST", "Directory sync requires a tenant GUID and an Entra object ID.");
    }
    if (args.groupIds.length > 500) {
      throw itamError("BAD_REQUEST", "Directory sync received too many groups.");
    }
    const directoryId = args.entraTenantId.trim();
    let company = await companyByDirectory(ctx, directoryId);
    if (company && company.entraDirectoryId?.toLowerCase() !== directoryId.toLowerCase()) {
      company = null;
    }
    if (!company) {
      const envDirectory = readEnvTenantId();
      const rows = await ctx.db.query("tenants").take(16);
      const hasCustomer = rows.some((row) => row.slug !== LOCAL_PREVIEW_SLUG);
      if (
        !hasCustomer &&
        envDirectory &&
        envDirectory.toLowerCase() === directoryId.toLowerCase()
      ) {
        company = await ensureDirectoryCompany(ctx, directoryId);
      } else {
        throw itamError("FORBIDDEN", "Directory sync tenant does not match this deployment.");
      }
    }
    if (company.status !== "active") {
      throw itamError("FORBIDDEN", "This company is suspended.");
    }
    if (!resolveSsoAddonEnabled(company)) {
      throw itamError("FORBIDDEN", "Microsoft sign-in is not enabled for this company.");
    }
    const groupIds = args.groupIds.filter((groupId) => isEntraGuid(groupId));
    await seedSystemRoles(ctx);
    const priorUsers = await ctx.db
      .query("users")
      .withIndex("by_tenant", (q) => q.eq("tenantId", company._id))
      .take(1);
    const priorMappings = await ctx.db
      .query("entraGroupRoleMappings")
      .withIndex("by_company", (q) => q.eq("tenantId", company._id))
      .take(1);
    const user = await upsertDirectoryUser(ctx, company._id, args);
    if (priorUsers.length === 0 && priorMappings.length === 0) {
      await grantSignupAdmin(ctx, company._id, user._id);
    }
    const result = await replaceEntraAccess(ctx, user, groupIds, args.source);
    await ctx.db.patch(user._id, {
      lastMembershipSyncAt: Date.now(),
      updatedAt: Date.now(),
    });
    const currentCompany = await ctx.db.get(company._id);
    if (currentCompany) {
      await assignSignupOwner(ctx, currentCompany, user._id);
    }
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
    if (user) {
      // A name chosen in Nidus wins over the sign-in token's name.
      const reported = args.displayName?.trim();
      await ctx.db.patch(user._id, {
        displayName: user.displayNameEditedAt !== undefined ? user.displayName : reported || user.displayName,
        membershipSyncError: args.message,
        lastMembershipSyncAt: now,
        updatedAt: now,
      });
    }
    if (!user) {
      // No Nidus user row (for example a first sign-in that was refused), so
      // there is nothing to patch or audit. Log so the failure is visible.
      console.warn(
        `Directory sync failed before a user row existed (revoke=${args.revoke}): ${args.message.slice(0, 300)}`,
      );
    }
    if (user && args.revoke) {
      await replaceEntraAccess(ctx, user, [], "graph");
    }
    if (user) {
      await writeAudit(ctx, {
        tenantId: user.tenantId,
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

/**
 * The first signer who receives signup_bootstrap is the company owner.
 * A later sync assigns that same user when the company was created before
 * `ownerUserId` existed. Group-mapped admins are not assigned here.
 */
async function assignSignupOwner(ctx: MutationCtx, company: Doc<"tenants">, userId: Id<"users">) {
  if (company.slug === LOCAL_PREVIEW_SLUG || company.ownerUserId) {
    return;
  }
  const user = await ctx.db.get(userId);
  if (!user || user.tenantId !== company._id || user.isArchived) {
    return;
  }
  const grants = await ctx.db
    .query("userRoleGrants")
    .withIndex("by_user", (q) => q.eq("userId", userId))
    .take(20);
  if (!grants.some((grant) => grant.source === "signup_bootstrap")) {
    return;
  }
  await ctx.db.patch(company._id, { ownerUserId: userId, updatedAt: Date.now() });
  await writeAudit(ctx, {
    tenantId: company._id,
    actorUserId: userId,
    action: "owner.assigned",
    entityTable: "tenants",
    entityId: company._id,
    afterJson: JSON.stringify({ source: "signup_bootstrap" }),
  });
}

async function grantSignupAdmin(
  ctx: Parameters<typeof seedSystemRoles>[0],
  tenantId: Id<"tenants">,
  userId: Id<"users">,
) {
  const admin = await ctx.db
    .query("roles")
    .withIndex("by_key", (q) => q.eq("key", "admin"))
    .unique();
  if (!admin) {
    return;
  }
  await ctx.db.insert("userRoleGrants", {
    tenantId,
    userId,
    roleId: admin._id,
    source: "signup_bootstrap",
    locationScope: "all",
    grantedAt: Date.now(),
  });
  await writeAudit(ctx, {
    tenantId,
    actorUserId: userId,
    action: "auth.signup_admin_granted",
    entityTable: "users",
    entityId: userId,
    metadataJson: JSON.stringify({ source: "signup_bootstrap" }),
  });
}

async function upsertDirectoryUser(
  ctx: Parameters<typeof seedSystemRoles>[0],
  tenantId: Id<"tenants">,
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
  const existing = byObject ?? byAuth;
  if (existing && existing.tenantId !== tenantId) {
    throw itamError("FORBIDDEN", "This sign-in already belongs to another company.");
  }

  const directoryName = args.displayName.trim() || "Entra user";
  const profile = {
    tenantId,
    betterAuthUserId: args.betterAuthUserId,
    entraObjectId: args.entraObjectId,
    entraTenantId: args.entraTenantId,
    // Directory sync owns the name until someone edits it in Nidus.
    displayName: existing?.displayNameEditedAt !== undefined ? existing.displayName : directoryName,
    directoryDisplayName: directoryName,
    ...(args.email ? { email: args.email } : {}),
    ...(args.userPrincipalName ? { userPrincipalName: args.userPrincipalName } : {}),
    membershipSyncError: undefined,
    updatedAt: now,
  };

  if (existing) {
    await ctx.db.patch(existing._id, profile);
    const updated = await ctx.db.get(existing._id);
    if (!updated) {
      throw itamError("BAD_REQUEST", "The directory user disappeared during sync.");
    }
    await linkDirectoryPersonToUser(ctx, updated);
    return updated;
  }

  await assertCanAddUser(ctx, tenantId);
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
  await linkDirectoryPersonToUser(ctx, created);
  return created;
}
