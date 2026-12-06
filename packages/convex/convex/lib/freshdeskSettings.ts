import { canonicalFreshdeskDomain } from "@itam/shared";
import type { Doc } from "../_generated/dataModel";
import { itamError } from "./errors";
import { assertSecretOmitted, auditSecret, last4 } from "./discoverySettings";
import { openSecret } from "./secretBox";

const MIN_SECRET = 8;
const MAX_SECRET = 512;
const FIELD = /^[A-Za-z][A-Za-z0-9_]{0,64}$/;

export type FreshdeskSecrets = {
  apiKey: string | null;
  webhookSecret: string | null;
};

export type PublicFreshdeskSettings = {
  enabled: boolean;
  source: "database" | "environment" | "unconfigured";
  domain: string | null;
  assetTagField: string | null;
  ingestSince: number | null;
  apiKeyConfigured: boolean;
  apiKeyLast4: string | null;
  webhookSecretConfigured: boolean;
  webhookSecretLast4: string | null;
  updatedAt: number | null;
  problem: string | null;
  webhookPath: string | null;
  sidebarPath: string | null;
};

export type FreshdeskRuntime = {
  domain: string;
  apiKey: string;
  webhookSecret: string;
  assetTagField: string | null;
  ingestSince: number;
  persistWatermark: boolean;
};

type StoredSettings = {
  domain: string | null;
  assetTagField: string | null;
  ingestSince: number | null;
};

function requireSecret(value: string, label: string) {
  if (value.length < MIN_SECRET || value.length > MAX_SECRET) {
    throw itamError("BAD_REQUEST", `${label} must be between ${MIN_SECRET} and ${MAX_SECRET} characters.`);
  }
  return value;
}

function keepOrSet(provided: string | undefined, existing: string | null, label: string, required: boolean) {
  const next = provided?.trim() ?? "";
  if (next) {
    return {
      value: requireSecret(next, label),
      change: existing === next ? ("unchanged" as const) : ("set" as const),
    };
  }
  if (existing && existing.length >= MIN_SECRET) {
    return { value: existing, change: "unchanged" as const };
  }
  if (!required) {
    return { value: null, change: "unchanged" as const };
  }
  throw itamError("BAD_REQUEST", `Enter the ${label} to save. Leave it blank only after it is already saved.`);
}

function parseSecrets(secretValue: string | undefined): FreshdeskSecrets {
  if (!secretValue?.trim()) {
    return { apiKey: null, webhookSecret: null };
  }
  try {
    const parsed = JSON.parse(secretValue) as Record<string, unknown>;
    if (!parsed || typeof parsed !== "object") {
      return { apiKey: secretValue.trim(), webhookSecret: null };
    }
    return {
      apiKey: typeof parsed.apiKey === "string" ? parsed.apiKey : null,
      webhookSecret: typeof parsed.webhookSecret === "string" ? parsed.webhookSecret : null,
    };
  } catch {
    return { apiKey: secretValue.trim(), webhookSecret: null };
  }
}

export function parseFreshdeskSettings(settingsJson: string | undefined): StoredSettings {
  if (!settingsJson) {
    return { domain: null, assetTagField: null, ingestSince: null };
  }
  try {
    const value = JSON.parse(settingsJson) as Record<string, unknown>;
    const domain = typeof value.domain === "string" ? canonicalFreshdeskDomain(value.domain) : null;
    const field = typeof value.assetTagField === "string" && FIELD.test(value.assetTagField) ? value.assetTagField : null;
    const ingestSince = typeof value.ingestSince === "number" && Number.isFinite(value.ingestSince) ? value.ingestSince : null;
    return { domain, assetTagField: field, ingestSince };
  } catch {
    return { domain: null, assetTagField: null, ingestSince: null };
  }
}

function normalizeField(value: string | undefined) {
  const field = value?.trim() ?? "";
  if (!field) {
    return null;
  }
  if (!FIELD.test(field)) {
    throw itamError("BAD_REQUEST", "Asset tag field must be a Freshdesk custom field key such as cf_asset_tag.");
  }
  return field;
}

export function normalizeFreshdeskWrite(
  args: {
    enabled: boolean;
    domain: string;
    assetTagField?: string;
    apiKey?: string;
    webhookSecret?: string;
  },
  existing: FreshdeskSecrets,
  existingSince: number | null,
  now: number,
) {
  const domain = canonicalFreshdeskDomain(args.domain);
  if (!domain) {
    throw itamError("BAD_REQUEST", "Freshdesk domain must be one https subdomain of freshdesk.com.");
  }
  const assetTagField = normalizeField(args.assetTagField);
  const apiKey = keepOrSet(args.apiKey, existing.apiKey, "API key", args.enabled);
  const webhookSecret = keepOrSet(args.webhookSecret, existing.webhookSecret, "webhook secret", args.enabled);
  const ingestSince = existingSince ?? (args.enabled ? now : null);
  const secrets =
    apiKey.value || webhookSecret.value
      ? {
          ...(apiKey.value ? { apiKey: apiKey.value } : {}),
          ...(webhookSecret.value ? { webhookSecret: webhookSecret.value } : {}),
        }
      : null;
  return {
    enabled: args.enabled,
    domain,
    assetTagField,
    ingestSince,
    apiKey: apiKey.value,
    webhookSecret: webhookSecret.value,
    changes: { apiKey: apiKey.change, webhookSecret: webhookSecret.change },
    settingsJson: JSON.stringify({
      domain,
      assetTagField,
      ingestSince,
    }),
    secretValue: secrets ? JSON.stringify(secrets) : undefined,
  };
}

function paths(slug: string | null) {
  if (!slug) {
    return { webhookPath: null, sidebarPath: null };
  }
  return {
    webhookPath: `/freshdesk/webhook/${slug}`,
    sidebarPath: `/freshdesk/sidebar/${slug}`,
  };
}

function present(
  args: PublicFreshdeskSettings,
  secrets: Array<string | null | undefined>,
): PublicFreshdeskSettings {
  assertSecretOmitted(args, secrets);
  return args;
}

export function describeFreshdeskRow(
  row: Doc<"integrationConfigs"> | null,
  slug: string,
): PublicFreshdeskSettings {
  if (!row) {
    const env = readFreshdeskEnv();
    if (env && freshdeskEnvMatchesCompany(slug)) {
      return present(
        {
          enabled: true,
          source: "environment",
          domain: env.domain,
          assetTagField: env.assetTagField,
          ingestSince: null,
          apiKeyConfigured: true,
          apiKeyLast4: last4(env.apiKey),
          webhookSecretConfigured: true,
          webhookSecretLast4: last4(env.webhookSecret),
          updatedAt: null,
          problem: null,
          ...paths(slug),
        },
        [env.apiKey, env.webhookSecret],
      );
    }
    return {
      enabled: false,
      source: "unconfigured",
      domain: null,
      assetTagField: null,
      ingestSince: null,
      apiKeyConfigured: false,
      apiKeyLast4: null,
      webhookSecretConfigured: false,
      webhookSecretLast4: null,
      updatedAt: null,
      problem: null,
      ...paths(slug),
    };
  }
  const stored = parseFreshdeskSettings(row.settingsJson);
  const secrets = parseSecrets(openSecret(row.secretValue, "integration", row.tenantId));
  let problem: string | null = null;
  if (row.enabled) {
    if (!stored.domain) {
      problem = "Saved Freshdesk domain is not a freshdesk.com subdomain.";
    } else if (!secrets.apiKey || secrets.apiKey.length < MIN_SECRET) {
      problem = "Saved Freshdesk API key is missing.";
    } else if (!secrets.webhookSecret || secrets.webhookSecret.length < MIN_SECRET) {
      problem = "Saved Freshdesk webhook secret is missing.";
    }
  }
  return present(
    {
      enabled: row.enabled,
      source: "database",
      domain: stored.domain,
      assetTagField: stored.assetTagField,
      ingestSince: stored.ingestSince,
      apiKeyConfigured: Boolean(secrets.apiKey && secrets.apiKey.length >= MIN_SECRET),
      apiKeyLast4: last4(secrets.apiKey),
      webhookSecretConfigured: Boolean(secrets.webhookSecret && secrets.webhookSecret.length >= MIN_SECRET),
      webhookSecretLast4: last4(secrets.webhookSecret),
      updatedAt: row.updatedAt,
      problem,
      ...paths(slug),
    },
    [secrets.apiKey, secrets.webhookSecret],
  );
}

export function existingFreshdeskSecrets(row: Doc<"integrationConfigs"> | null) {
  return parseSecrets(openSecret(row?.secretValue, "integration", row?.tenantId));
}

export function readFreshdeskEnv(): Omit<FreshdeskRuntime, "ingestSince" | "persistWatermark"> | null {
  const domain = canonicalFreshdeskDomain(process.env.FRESHDESK_DOMAIN?.trim() ?? "");
  const apiKey = process.env.FRESHDESK_API_KEY?.trim() ?? "";
  const webhookSecret = process.env.FRESHDESK_WEBHOOK_SECRET?.trim() ?? "";
  const assetTagField = process.env.FRESHDESK_ASSET_TAG_FIELD?.trim() ?? "";
  if (!domain || apiKey.length < MIN_SECRET || webhookSecret.length < MIN_SECRET) {
    return null;
  }
  return {
    domain,
    apiKey,
    webhookSecret,
    assetTagField: assetTagField && FIELD.test(assetTagField) ? assetTagField : null,
  };
}

export function freshdeskEnvMatchesCompany(slug: string) {
  const configured = process.env.FRESHDESK_COMPANY_SLUG?.trim().toLowerCase() ?? "";
  return configured.length > 0 && configured === slug;
}

export function freshdeskRuntimeFromRow(row: Doc<"integrationConfigs">, now: number): FreshdeskRuntime | null {
  if (!row.enabled) {
    return null;
  }
  const described = describeFreshdeskRow(row, "unused");
  if (described.problem || !described.domain) {
    return null;
  }
  const secrets = parseSecrets(openSecret(row.secretValue, "integration", row.tenantId));
  if (!secrets.apiKey || !secrets.webhookSecret) {
    return null;
  }
  const stored = parseFreshdeskSettings(row.settingsJson);
  return {
    domain: described.domain,
    apiKey: secrets.apiKey,
    webhookSecret: secrets.webhookSecret,
    assetTagField: stored.assetTagField,
    ingestSince: stored.ingestSince ?? now,
    persistWatermark: stored.ingestSince === null,
  };
}

export function freshdeskAuditView(args: {
  enabled: boolean;
  domain: string | null;
  assetTagField: string | null;
  ingestSince: number | null;
  apiKey: string | null;
  webhookSecret: string | null;
}) {
  return {
    enabled: args.enabled,
    domain: args.domain,
    assetTagField: args.assetTagField,
    ingestSince: args.ingestSince,
    apiKey: auditSecret(args.apiKey),
    webhookSecret: auditSecret(args.webhookSecret),
  };
}
