import { v } from "convex/values";
import { internalQuery, mutation, query } from "./_generated/server";
import { requirePermission } from "./lib/access";
import { writeAudit } from "./lib/audit";
import {
  auditEntraSnapshot,
  describeEntraSettings,
  INVALID_ENTRA_SETTINGS_MESSAGE,
  loadEntraAuthMaterial,
  normalizeEntraWrite,
  resolveOrganizationTenant,
  parseEntraRow,
  type PublicEntraSettings,
} from "./lib/entraSettings";

const publicSettingsValidator = v.object({
  source: v.union(v.literal("database"), v.literal("environment"), v.literal("unconfigured")),
  tenantId: v.union(v.string(), v.null()),
  clientId: v.union(v.string(), v.null()),
  authority: v.string(),
  scopes: v.array(v.string()),
  clientSecretConfigured: v.boolean(),
  clientSecretLast4: v.union(v.string(), v.null()),
  clientSecretUpdatedAt: v.union(v.number(), v.null()),
  updatedAt: v.union(v.number(), v.null()),
  redirectUri: v.union(v.string(), v.null()),
  problem: v.union(v.string(), v.null()),
});

const runtimeValidator = v.union(
  v.null(),
  v.object({
    tenantId: v.string(),
    clientId: v.string(),
    clientSecret: v.string(),
    authority: v.string(),
    scopes: v.array(v.string()),
  }),
);

export const getSettings = query({
  args: {},
  returns: publicSettingsValidator,
  handler: async (ctx): Promise<PublicEntraSettings> => {
    await requirePermission(ctx, "admin.access");
    return await describeEntraSettings(ctx);
  },
});

export const updateSettings = mutation({
  args: {
    tenantId: v.string(),
    clientId: v.string(),
    clientSecret: v.optional(v.string()),
    authority: v.optional(v.string()),
    scopes: v.optional(v.array(v.string())),
  },
  returns: v.object({
    updatedAt: v.number(),
    clientSecretConfigured: v.boolean(),
    clientSecretLast4: v.union(v.string(), v.null()),
    clientSecretChange: v.union(v.literal("set"), v.literal("unchanged"), v.literal("cleared")),
  }),
  handler: async (ctx, args) => {
    const access = await requirePermission(ctx, "admin.access");
    const rows = await ctx.db
      .query("integrationConfigs")
      .withIndex("by_provider", (q) => q.eq("provider", "entra"))
      .take(5);
    rows.sort((left, right) => right.updatedAt - left.updatedAt);
    const current = rows[0] ?? null;
    const existing = current ? parseEntraRow(current) : null;
    const now = Date.now();
    const next = normalizeEntraWrite(args, existing, now);
    const previousSecret =
      existing?.status === "ready" ? existing.config.clientSecret : (existing?.clientSecret ?? null);
    const before = existing
      ? auditEntraSnapshot({
          tenantId: existing.status === "ready" ? existing.config.tenantId : existing.tenantId,
          clientId: existing.status === "ready" ? existing.config.clientId : existing.clientId,
          authority: existing.status === "ready" ? existing.config.authority : existing.authority,
          scopes: existing.status === "ready" ? existing.config.scopes : existing.scopes,
          clientSecret: previousSecret,
        })
      : null;
    const after = auditEntraSnapshot({
      tenantId: next.tenantId,
      clientId: next.clientId,
      authority: next.authority,
      scopes: next.scopes,
      clientSecret: next.clientSecret,
    });

    const document = {
      provider: "entra" as const,
      enabled: true,
      settingsJson: next.settingsJson,
      secretEnvName: "MICROSOFT_CLIENT_SECRET",
      secretValue: next.clientSecret,
      updatedByUserId: access.user._id,
      updatedAt: now,
    };
    const configId = current
      ? current._id
      : await ctx.db.insert("integrationConfigs", document);
    if (current) {
      await ctx.db.patch(current._id, document);
    }
    for (const extra of rows.slice(1)) {
      await ctx.db.delete(extra._id);
    }

    await writeAudit(ctx, {
      actorUserId: access.user._id,
      action: "admin.entra_settings_updated",
      entityTable: "integrationConfigs",
      entityId: configId,
      ...(before ? { beforeJson: JSON.stringify(before) } : {}),
      afterJson: JSON.stringify(after),
      metadataJson: JSON.stringify({ clientSecretChange: next.clientSecretChange }),
    });

    return {
      updatedAt: now,
      clientSecretConfigured: true,
      clientSecretLast4: after.clientSecretLast4,
      clientSecretChange: next.clientSecretChange,
    };
  },
});

/** Live credentials for Better Auth. Internal only: includes the client secret. */
export const readRuntime = internalQuery({
  args: {},
  returns: runtimeValidator,
  handler: async (ctx) => {
    const material = await loadEntraAuthMaterial(ctx);
    if (material.status === "invalid") {
      throw new Error(INVALID_ENTRA_SETTINGS_MESSAGE);
    }
    if (material.status === "missing") {
      return null;
    }
    return {
      tenantId: material.config.tenantId,
      clientId: material.config.clientId,
      clientSecret: material.config.clientSecret,
      authority: material.config.authority,
      scopes: material.config.scopes,
    };
  },
});

/** Tenant used to accept or reject Microsoft tokens. Does not return secrets. */
export const readEffectiveTenant = internalQuery({
  args: {},
  returns: v.object({
    status: v.union(v.literal("ready"), v.literal("missing"), v.literal("invalid")),
    tenantId: v.union(v.string(), v.null()),
  }),
  handler: async (ctx) => {
    const tenant = await resolveOrganizationTenant(ctx);
    if (tenant.status !== "ready") {
      return { status: tenant.status, tenantId: null };
    }
    return { status: "ready" as const, tenantId: tenant.tenantId };
  },
});
