/**
 * Admin settings for Jamf Pro, Kandji and Google Workspace device discovery.
 * Devices flow through the same Discovery queue as Intune and Datto
 * (`discovery.syncNow` with the provider, and the hourly sync).
 */
import { EXTERNAL_SOURCE_LABELS, MDM_SOURCES } from "@itam/shared";
import { v } from "convex/values";
import { mutation, query } from "./_generated/server";
import { requirePermission } from "./lib/access";
import { writeAudit } from "./lib/audit";
import { hasEntitlement, requireEntitlement } from "./lib/billing";
import { auditSecret } from "./lib/discoverySettings";
import { itamError } from "./lib/errors";
import { entitlementFor } from "./lib/mdmEntitlement";
import { cleanMdmFields, cleanMdmSecret, describeMdmRow, mdmRow } from "./lib/mdmSources";
import { sealSecret } from "./lib/secretBox";

const mdmProvider = v.union(v.literal("jamf"), v.literal("kandji"), v.literal("google"));

export const getSettings = query({
  args: {},
  handler: async (ctx) => {
    const access = await requirePermission(ctx, "admin.access");
    const settings = [];
    for (const provider of MDM_SOURCES) {
      settings.push({
        ...describeMdmRow(provider, await mdmRow(ctx, access.company._id, provider)),
        label: EXTERNAL_SOURCE_LABELS[provider],
        entitled: await hasEntitlement(ctx, access.company, entitlementFor(provider)),
      });
    }
    return { settings };
  },
});

export const saveSettings = mutation({
  args: {
    provider: mdmProvider,
    enabled: v.boolean(),
    fields: v.record(v.string(), v.string()),
    /** Blank keeps the saved secret. */
    secret: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const access = await requirePermission(ctx, "admin.access");
    const tenantId = access.company._id;
    if (args.enabled) await requireEntitlement(ctx, access.company, entitlementFor(args.provider));
    const current = await mdmRow(ctx, tenantId, args.provider);
    const fields = cleanMdmFields(args.provider, args.fields);
    const typed = args.secret?.trim() ? cleanMdmSecret(args.provider, args.secret) : null;
    // Stored encrypted when ITAM_SECRETS_KEY is set (lib/secretBox.ts).
    const secretValue = typed ? sealSecret(typed, "integration", tenantId) : current?.secretValue;
    if (args.enabled && !secretValue) {
      throw itamError("BAD_REQUEST", `Enter the ${args.provider === "google" ? "service account key" : args.provider === "jamf" ? "client secret" : "API token"} once.`);
    }
    const now = Date.now();
    const document = {
      tenantId,
      provider: args.provider,
      enabled: args.enabled,
      settingsJson: JSON.stringify(fields),
      secretEnvName: `${args.provider.toUpperCase()}_SECRET`,
      ...(secretValue ? { secretValue } : {}),
      updatedByUserId: access.user._id,
      updatedAt: now,
    };
    if (current) await ctx.db.patch(current._id, document);
    else await ctx.db.insert("integrationConfigs", document);
    await writeAudit(ctx, {
      tenantId,
      actorUserId: access.user._id,
      action: "discovery.source_settings_saved",
      entityTable: "integrationConfigs",
      entityId: args.provider,
      afterJson: JSON.stringify({ provider: args.provider, enabled: args.enabled, ...fields, secret: auditSecret(typed) }),
    });
    return { ok: true };
  },
});
