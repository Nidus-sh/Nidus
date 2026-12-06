import {
  isEntraGuid,
  LOCAL_PREVIEW_SLUG,
  ROLE_DETAILS,
  ROLE_KEYS,
  ROLE_PERMISSIONS,
} from "@itam/shared";
import type { MutationCtx } from "../_generated/server";
import { writeAudit } from "./audit";
import { companyByDirectory, ensureDirectoryCompany } from "./company";
import { readEnvTenantId } from "./entraSettings";

export async function seedSystemRoles(ctx: MutationCtx) {
  const now = Date.now();
  let insertedRoles = 0;
  let insertedPermissions = 0;

  for (const key of ROLE_KEYS) {
    const details = ROLE_DETAILS[key];
    let role = await ctx.db
      .query("roles")
      .withIndex("by_key", (q) => q.eq("key", key))
      .unique();

    if (!role) {
      const roleId = await ctx.db.insert("roles", {
        key,
        name: details.name,
        description: details.description,
        isSystem: true,
        isArchived: false,
        createdAt: now,
        updatedAt: now,
      });
      role = await ctx.db.get(roleId);
      insertedRoles += 1;
    }

    if (!role) {
      continue;
    }

    for (const permission of ROLE_PERMISSIONS[key]) {
      const existing = await ctx.db
        .query("rolePermissions")
        .withIndex("by_role_and_permission", (q) =>
          q.eq("roleId", role._id).eq("permission", permission),
        )
        .unique();
      if (!existing) {
        await ctx.db.insert("rolePermissions", {
          roleId: role._id,
          permission,
        });
        insertedPermissions += 1;
      }
    }
  }

  const bootstrapMapped = await ensureBootstrapAdminMapping(ctx);
  if (insertedRoles > 0 || insertedPermissions > 0 || bootstrapMapped) {
    await writeAudit(ctx, {
      action: "rbac.roles_seeded",
      entityTable: "roles",
      entityId: "system",
      metadataJson: JSON.stringify({
        insertedRoles,
        insertedPermissions,
        bootstrapMapped,
      }),
    });
  }

  return { insertedRoles, insertedPermissions, bootstrapMapped };
}

async function ensureBootstrapAdminMapping(ctx: MutationCtx) {
  const groupId = process.env.ITAM_BOOTSTRAP_ADMIN_GROUP_ID?.trim();
  const directoryId = readEnvTenantId();
  if (!groupId || !isEntraGuid(groupId) || !directoryId) {
    return false;
  }

  let company = await companyByDirectory(ctx, directoryId);
  if (!company) {
    const rows = await ctx.db.query("tenants").take(16);
    if (rows.some((row) => row.slug !== LOCAL_PREVIEW_SLUG)) {
      return false;
    }
    company = await ensureDirectoryCompany(ctx, directoryId, "Organization");
  }
  const admin = await ctx.db
    .query("roles")
    .withIndex("by_key", (q) => q.eq("key", "admin"))
    .unique();
  if (!admin) {
    return false;
  }

  const existing = await ctx.db
    .query("entraGroupRoleMappings")
    .withIndex("by_company_and_group", (q) =>
      q.eq("tenantId", company._id).eq("entraGroupObjectId", groupId),
    )
    .take(10);
  if (existing.some((mapping) => mapping.roleId === admin._id)) {
    return false;
  }

  const now = Date.now();
  const mappingId = await ctx.db.insert("entraGroupRoleMappings", {
    tenantId: company._id,
    entraTenantId: directoryId,
    entraGroupObjectId: groupId,
    roleId: admin._id,
    displayLabel: "Bootstrap admin group",
    createdAt: now,
    updatedAt: now,
  });
  await writeAudit(ctx, {
    tenantId: company._id,
    action: "rbac.bootstrap_admin_group",
    entityTable: "entraGroupRoleMappings",
    entityId: mappingId,
    afterJson: JSON.stringify({
      entraTenantId: directoryId,
      entraGroupObjectId: groupId,
      roleId: admin._id,
    }),
  });
  return true;
}
