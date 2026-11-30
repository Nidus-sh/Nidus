import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import { entitlementMissingMessage } from "@itam/shared";
import { writeAudit } from "./audit";
import { companyEntitlements, loadBillingRow } from "./billing";
import { auditEntraSnapshot, normalizeEntraWrite, parseEntraRow } from "./entraSettings";
import { itamError } from "./errors";
import { sealSecret } from "./secretBox";

export async function entraRowsForCompany(ctx: QueryCtx | MutationCtx, companyId: Id<"tenants">) {
  const rows = await ctx.db
    .query("integrationConfigs")
    .withIndex("by_company_and_provider", (q) => q.eq("tenantId", companyId).eq("provider", "entra"))
    .take(5);
  rows.sort((left, right) => right.updatedAt - left.updatedAt);
  return rows;
}

/**
 * Saves a company's Entra app and turns on the paid SSO add-on. Shared by the
 * company admin Entra page and the operator "Set up SSO" dialog so both keep
 * the same validation, directory uniqueness check, and secret redaction in
 * the audit log.
 */
export async function saveCompanyEntraSettings(
  ctx: MutationCtx,
  company: Doc<"tenants">,
  args: {
    tenantId: string;
    clientId: string;
    clientSecret?: string;
    authority?: string;
    scopes?: string[];
  },
  actor: { actorUserId?: Id<"users">; actorOperatorId?: Id<"platformOperators"> },
) {
  // On a plan (#97) SSO comes from the Entra add-on or Business; the save
  // cannot turn it on. A legacy company keeps the old stamp below.
  const onPlan = (await loadBillingRow(ctx, company._id)) !== null;
  if (onPlan && !(await companyEntitlements(ctx, company)).has.sso) {
    throw itamError("FORBIDDEN", entitlementMissingMessage("sso"));
  }
  const rows = await entraRowsForCompany(ctx, company._id);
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

  const owner = await ctx.db
    .query("tenants")
    .withIndex("by_entra_directory", (q) => q.eq("entraDirectoryId", next.tenantId))
    .unique();
  if (owner && owner._id !== company._id) {
    throw itamError("BAD_REQUEST", "That Entra directory is already used by another company.");
  }
  const document = {
    tenantId: company._id,
    provider: "entra" as const,
    enabled: true,
    settingsJson: next.settingsJson,
    secretEnvName: "MICROSOFT_CLIENT_SECRET",
    secretValue: sealSecret(next.clientSecret, "integration", company._id),
    ...(actor.actorUserId ? { updatedByUserId: actor.actorUserId } : {}),
    updatedAt: now,
  };
  const configId = current ? current._id : await ctx.db.insert("integrationConfigs", document);
  if (current) {
    await ctx.db.patch(current._id, actor.actorUserId ? document : { ...document, updatedByUserId: undefined });
  }
  for (const extra of rows.slice(1)) {
    await ctx.db.delete(extra._id);
  }
  await ctx.db.patch(company._id, {
    entraDirectoryId: next.tenantId,
    ...(onPlan ? {} : { ssoAddonEnabled: true }),
    updatedAt: now,
  });

  await writeAudit(ctx, {
    tenantId: company._id,
    ...(actor.actorUserId ? { actorUserId: actor.actorUserId } : {}),
    ...(actor.actorOperatorId ? { actorOperatorId: actor.actorOperatorId } : {}),
    action: actor.actorOperatorId ? "platform.sso_configured" : "admin.entra_settings_updated",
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
}
