import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import { last4 } from "./discoverySettings";
import { publicHttpsOrigin } from "./mdmSources";
import { openSecret } from "./secretBox";

type Reader = QueryCtx | MutationCtx;

const MIN_URL = 12;
const MAX_URL = 512;

/**
 * Hosts that serve Teams incoming webhooks and Power Automate "Workflows"
 * webhooks. Anything else is refused so a saved URL cannot point Convex at a
 * private, loopback or metadata address.
 */
const TEAMS_HOST_SUFFIXES = [".webhook.office.com", ".logic.azure.com", ".powerplatform.com"];
const TEAMS_HOSTS = new Set(["outlook.office.com", "outlook.office365.com"]);

export function isTeamsWebhookHost(host: string) {
  const lower = host.toLowerCase();
  return TEAMS_HOSTS.has(lower) || TEAMS_HOST_SUFFIXES.some((suffix) => lower.endsWith(suffix));
}

export function canonicalTeamsWebhook(value: string) {
  let url: URL;
  try {
    url = new URL(value.trim());
  } catch {
    return null;
  }
  if (!publicHttpsOrigin(url.origin) || url.username || url.password || !isTeamsWebhookHost(url.hostname)) {
    return null;
  }
  const normalized = url.toString();
  if (normalized.length < MIN_URL || normalized.length > MAX_URL) {
    return null;
  }
  return normalized;
}

export function teamsEnvMatchesCompany(slug: string) {
  const expected = process.env.ITAM_TEAMS_COMPANY_SLUG?.trim();
  return Boolean(expected && expected === slug);
}

export function teamsEnvWebhook() {
  return canonicalTeamsWebhook(process.env.ITAM_TEAMS_WEBHOOK_URL ?? "");
}

async function teamsRow(ctx: Reader, tenantId: Id<"tenants">) {
  const rows = await ctx.db
    .query("integrationConfigs")
    .withIndex("by_company_and_provider", (q) => q.eq("tenantId", tenantId).eq("provider", "teams"))
    .take(1);
  return rows[0] ?? null;
}

export async function publicTeams(ctx: Reader, company: Doc<"tenants">) {
  const row = await teamsRow(ctx, company._id);
  if (row) {
    const webhook = openSecret(row.secretValue, "integration", row.tenantId);
    return {
      enabled: row.enabled,
      source: "database" as const,
      configured: Boolean(webhook && webhook.length >= MIN_URL),
      last4: last4(webhook),
      updatedAt: row.updatedAt,
    };
  }
  const envWebhook = teamsEnvMatchesCompany(company.slug) ? teamsEnvWebhook() : null;
  if (envWebhook) {
    return {
      enabled: true,
      source: "environment" as const,
      configured: true,
      last4: last4(envWebhook),
      updatedAt: null,
    };
  }
  return {
    enabled: false,
    source: "unconfigured" as const,
    configured: false,
    last4: null,
    updatedAt: null,
  };
}

/** Saved row wins. A disabled row does not fall back to env. Null when the URL is not a Teams host. */
export async function teamsWebhookForSend(ctx: Reader, tenantId: Id<"tenants">) {
  const company = await ctx.db.get(tenantId);
  if (!company || company.status !== "active") {
    return null;
  }
  const row = await teamsRow(ctx, tenantId);
  if (row) {
    if (!row.enabled || !row.secretValue) {
      return null;
    }
    // Checked again at send time, so a URL saved before the host rules cannot be used to reach another address.
    return canonicalTeamsWebhook(openSecret(row.secretValue, "integration", row.tenantId) ?? "");
  }
  if (!teamsEnvMatchesCompany(company.slug)) {
    return null;
  }
  return teamsEnvWebhook();
}
