import { isEntraGuid, isOrganizationTenantId } from "@itam/shared";
import type { Doc } from "../_generated/dataModel";
import { itamError } from "./errors";
import type { DiscoveryProvider } from "./discoveryModel";
import { openSecret } from "./secretBox";
import { EXTERNAL_SOURCE_LABELS } from "@itam/shared";

const MIN_SECRET = 8;
const MAX_SECRET = 512;

export type IntuneCredentialSource = "entra" | "custom";

export type PublicIntuneSettings = {
  enabled: boolean;
  source: "database" | "environment" | "unconfigured";
  credentialSource: IntuneCredentialSource;
  directoryId: string | null;
  clientId: string | null;
  clientSecretConfigured: boolean;
  clientSecretLast4: string | null;
  updatedAt: number | null;
  problem: string | null;
};

export type PublicDattoSettings = {
  enabled: boolean;
  source: "database" | "environment" | "unconfigured";
  apiUrl: string | null;
  /** Always null; kept so older app builds still decode the settings. */
  username: string | null;
  apiKeyConfigured: boolean;
  apiKeyLast4: string | null;
  apiSecretConfigured: boolean;
  apiSecretLast4: string | null;
  /** Always false; kept for older app builds, as `username`. */
  passwordConfigured: boolean;
  updatedAt: number | null;
  problem: string | null;
};

export type IntuneRuntime = {
  directoryId: string;
  clientId: string;
  clientSecret: string;
};

/**
 * Datto RMM signs in with the API key and API secret key from a user's API
 * details (Setup → Users → API). Its token endpoint takes the fixed client
 * `public-client`/`public`; no portal username or password is involved.
 */
export type DattoRuntime = {
  apiUrl: string;
  apiKey: string;
  apiSecret: string;
};

type DattoSecrets = {
  apiKey: string | null;
  apiSecret: string | null;
  password: string | null;
};

export function last4(secret: string | null | undefined) {
  if (!secret || secret.length < MIN_SECRET) {
    return null;
  }
  return secret.slice(-4);
}

export function assertSecretOmitted(value: unknown, secrets: Array<string | null | undefined>) {
  const encoded = JSON.stringify(value);
  for (const secret of secrets) {
    if (secret && secret.length >= MIN_SECRET && encoded.includes(secret)) {
      throw itamError("MISCONFIGURED", "Integration settings could not be shown.");
    }
  }
}

export function auditSecret(secret: string | null | undefined) {
  return {
    configured: Boolean(secret && secret.length >= MIN_SECRET),
    last4: last4(secret),
  };
}

function requireSecret(value: string, label: string) {
  if (value.length < MIN_SECRET || value.length > MAX_SECRET) {
    throw itamError("BAD_REQUEST", `${label} must be between ${MIN_SECRET} and ${MAX_SECRET} characters.`);
  }
  return value;
}

function keepOrSet(provided: string | undefined, existing: string | null, label: string) {
  const next = provided?.trim() ?? "";
  if (next) {
    return { value: requireSecret(next, label), change: existing === next ? ("unchanged" as const) : ("set" as const) };
  }
  if (existing) {
    return { value: existing, change: "unchanged" as const };
  }
  throw itamError("BAD_REQUEST", `Enter the ${label} to save. Leave it blank only after it is already saved.`);
}

export function isAllowedDattoUrl(value: string) {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return false;
  }
  if (url.protocol !== "https:" || url.username || url.password || url.port) {
    return false;
  }
  const host = url.hostname.toLowerCase();
  if (host === "localhost" || host.endsWith(".localhost")) {
    return false;
  }
  return host === "centrastage.net" || host.endsWith(".centrastage.net") || host.endsWith(".datto.com");
}

export function normalizeDattoUrl(value: string) {
  const trimmed = value.trim().replace(/\/+$/, "");
  if (!isAllowedDattoUrl(trimmed)) {
    throw itamError(
      "BAD_REQUEST",
      "Datto API URL must be an https host on centrastage.net or datto.com.",
    );
  }
  return trimmed;
}

function parseDattoSecrets(secretValue: string | undefined): DattoSecrets {
  if (!secretValue?.trim()) {
    return { apiKey: null, apiSecret: null, password: null };
  }
  try {
    const parsed = JSON.parse(secretValue) as Record<string, unknown>;
    if (!parsed || typeof parsed !== "object") {
      return { apiKey: null, apiSecret: secretValue.trim(), password: null };
    }
    return {
      apiKey: typeof parsed.apiKey === "string" ? parsed.apiKey : null,
      apiSecret: typeof parsed.apiSecret === "string" ? parsed.apiSecret : null,
      password: typeof parsed.password === "string" ? parsed.password : null,
    };
  } catch {
    return { apiKey: null, apiSecret: secretValue.trim(), password: null };
  }
}

export function normalizeIntuneWrite(
  args: {
    enabled: boolean;
    credentialSource: IntuneCredentialSource;
    directoryId?: string;
    clientId?: string;
    clientSecret?: string;
  },
  existingSecret: string | null,
  now: number,
) {
  if (args.credentialSource === "entra") {
    return {
      enabled: args.enabled,
      credentialSource: "entra" as const,
      directoryId: null,
      clientId: null,
      clientSecret: null,
      clientSecretChange: "unchanged" as const,
      settingsJson: JSON.stringify({
        credentialSource: "entra",
        clientSecretUpdatedAt: null,
      }),
    };
  }
  const directoryId = args.directoryId?.trim() ?? "";
  const clientId = args.clientId?.trim() ?? "";
  if (!isOrganizationTenantId(directoryId)) {
    throw itamError("BAD_REQUEST", "Intune directory id must be the organization tenant GUID.");
  }
  if (!isEntraGuid(clientId)) {
    throw itamError("BAD_REQUEST", "Intune application client id must be a GUID.");
  }
  const secret = keepOrSet(args.clientSecret, existingSecret, "client secret");
  return {
    enabled: args.enabled,
    credentialSource: "custom" as const,
    directoryId,
    clientId,
    clientSecret: secret.value,
    clientSecretChange: secret.change,
    settingsJson: JSON.stringify({
      credentialSource: "custom",
      directoryId,
      clientId,
      clientSecretUpdatedAt: secret.change === "set" ? now : now,
    }),
  };
}

export function normalizeDattoWrite(
  args: {
    enabled: boolean;
    apiUrl: string;
    /** Ignored: older app builds still send it. Datto RMM needs only the API key and secret. */
    username?: string;
    apiKey?: string;
    apiSecret?: string;
    /** Ignored, as `username`. */
    password?: string;
  },
  existing: DattoSecrets,
  now: number,
) {
  const apiUrl = normalizeDattoUrl(args.apiUrl);
  const apiKey = keepOrSet(args.apiKey, existing.apiKey, "API key");
  const apiSecret = keepOrSet(args.apiSecret, existing.apiSecret, "API secret key");
  return {
    enabled: args.enabled,
    apiUrl,
    secrets: {
      apiKey: apiKey.value,
      apiSecret: apiSecret.value,
    },
    changes: {
      apiKey: apiKey.change,
      apiSecret: apiSecret.change,
    },
    settingsJson: JSON.stringify({
      apiUrl,
      secretsUpdatedAt: now,
    }),
    secretValue: JSON.stringify({
      apiKey: apiKey.value,
      apiSecret: apiSecret.value,
    }),
  };
}

export function describeIntuneRow(row: Doc<"integrationConfigs"> | null): PublicIntuneSettings {
  if (!row) {
    const env = readIntuneEnv();
    if (env) {
      const settings: PublicIntuneSettings = {
        enabled: true,
        source: "environment",
        credentialSource: "custom",
        directoryId: env.directoryId,
        clientId: env.clientId,
        clientSecretConfigured: true,
        clientSecretLast4: last4(env.clientSecret),
        updatedAt: null,
        problem: null,
      };
      assertSecretOmitted(settings, [env.clientSecret]);
      return settings;
    }
    return {
      enabled: false,
      source: "unconfigured",
      credentialSource: "entra",
      directoryId: null,
      clientId: null,
      clientSecretConfigured: false,
      clientSecretLast4: null,
      updatedAt: null,
      problem: null,
    };
  }
  let parsed: Record<string, unknown> = {};
  try {
    const value = JSON.parse(row.settingsJson) as unknown;
    if (value && typeof value === "object") {
      parsed = value as Record<string, unknown>;
    }
  } catch {
    parsed = {};
  }
  const credentialSource = parsed.credentialSource === "custom" ? "custom" : "entra";
  const directoryId = typeof parsed.directoryId === "string" ? parsed.directoryId : null;
  const clientId = typeof parsed.clientId === "string" ? parsed.clientId : null;
  const secret = openSecret(row.secretValue, "integration", row.tenantId)?.trim() || null;
  let problem: string | null = null;
  if (row.enabled && credentialSource === "custom") {
    if (!directoryId || !isOrganizationTenantId(directoryId) || !clientId || !isEntraGuid(clientId)) {
      problem = "Saved Intune application settings are incomplete.";
    } else if (!secret || secret.length < MIN_SECRET) {
      problem = "Saved Intune client secret is missing.";
    }
  }
  const settings: PublicIntuneSettings = {
    enabled: row.enabled,
    source: "database",
    credentialSource,
    directoryId,
    clientId,
    clientSecretConfigured: Boolean(secret && secret.length >= MIN_SECRET),
    clientSecretLast4: last4(secret),
    updatedAt: row.updatedAt,
    problem,
  };
  assertSecretOmitted(settings, [secret]);
  return settings;
}

export function describeDattoRow(row: Doc<"integrationConfigs"> | null): PublicDattoSettings {
  if (!row) {
    const env = readDattoEnv();
    if (env) {
      const settings: PublicDattoSettings = {
        enabled: true,
        source: "environment",
        apiUrl: env.apiUrl,
        username: null,
        apiKeyConfigured: true,
        apiKeyLast4: last4(env.apiKey),
        apiSecretConfigured: true,
        apiSecretLast4: last4(env.apiSecret),
        passwordConfigured: false,
        updatedAt: null,
        problem: null,
      };
      assertSecretOmitted(settings, [env.apiKey, env.apiSecret]);
      return settings;
    }
    return {
      enabled: false,
      source: "unconfigured",
      apiUrl: null,
      username: null,
      apiKeyConfigured: false,
      apiKeyLast4: null,
      apiSecretConfigured: false,
      apiSecretLast4: null,
      passwordConfigured: false,
      updatedAt: null,
      problem: null,
    };
  }
  let apiUrl: string | null = null;
  try {
    const value = JSON.parse(row.settingsJson) as Record<string, unknown>;
    apiUrl = typeof value.apiUrl === "string" ? value.apiUrl : null;
  } catch {
    apiUrl = null;
  }
  const secrets = parseDattoSecrets(openSecret(row.secretValue, "integration", row.tenantId));
  let problem: string | null = null;
  if (row.enabled) {
    if (!apiUrl || !isAllowedDattoUrl(apiUrl)) {
      problem = "Saved Datto API URL is not a supported host.";
    } else if (!secrets.apiKey || !secrets.apiSecret) {
      problem = "Saved Datto API key or secret key is missing. Enter both again.";
    }
  }
  const settings: PublicDattoSettings = {
    enabled: row.enabled,
    source: "database",
    apiUrl,
    username: null,
    apiKeyConfigured: Boolean(secrets.apiKey && secrets.apiKey.length >= MIN_SECRET),
    apiKeyLast4: last4(secrets.apiKey),
    apiSecretConfigured: Boolean(secrets.apiSecret && secrets.apiSecret.length >= MIN_SECRET),
    apiSecretLast4: last4(secrets.apiSecret),
    passwordConfigured: false,
    updatedAt: row.updatedAt,
    problem,
  };
  assertSecretOmitted(settings, [secrets.apiKey, secrets.apiSecret, secrets.password]);
  return settings;
}

export function existingIntuneSecret(row: Doc<"integrationConfigs"> | null) {
  return openSecret(row?.secretValue, "integration", row?.tenantId)?.trim() || null;
}

export function existingDattoSecrets(row: Doc<"integrationConfigs"> | null) {
  return parseDattoSecrets(openSecret(row?.secretValue, "integration", row?.tenantId));
}

export function readIntuneEnv(): IntuneRuntime | null {
  const directoryId = process.env.INTUNE_DIRECTORY_ID?.trim() || process.env.MICROSOFT_TENANT_ID?.trim() || "";
  const clientId = process.env.INTUNE_CLIENT_ID?.trim() || "";
  const clientSecret = process.env.INTUNE_CLIENT_SECRET?.trim() || "";
  if (!isOrganizationTenantId(directoryId) || !isEntraGuid(clientId) || clientSecret.length < MIN_SECRET) {
    return null;
  }
  return { directoryId, clientId, clientSecret };
}

export function readDattoEnv(): DattoRuntime | null {
  const apiUrl = process.env.DATTO_API_URL?.trim() ?? "";
  const apiKey = process.env.DATTO_API_KEY?.trim() ?? "";
  const apiSecret = process.env.DATTO_API_SECRET?.trim() ?? "";
  if (!apiUrl || !isAllowedDattoUrl(apiUrl.replace(/\/+$/, ""))) {
    return null;
  }
  if (apiKey.length < MIN_SECRET || apiSecret.length < MIN_SECRET) {
    return null;
  }
  return { apiUrl: apiUrl.replace(/\/+$/, ""), apiKey, apiSecret };
}

export function dattoEnvMatchesCompany(slug: string) {
  const configured = process.env.DATTO_COMPANY_SLUG?.trim().toLowerCase() ?? "";
  return configured.length > 0 && configured === slug;
}

export function intuneEnvMatchesCompany(directoryId: string | undefined) {
  const env = readIntuneEnv();
  if (!env || !directoryId) {
    return false;
  }
  return env.directoryId.toLowerCase() === directoryId.toLowerCase();
}

export function intuneRuntimeFromRow(row: Doc<"integrationConfigs">): IntuneRuntime | null {
  const described = describeIntuneRow(row);
  if (!row.enabled || described.problem || described.credentialSource !== "custom") {
    return null;
  }
  const secret = openSecret(row.secretValue, "integration", row.tenantId)?.trim() ?? "";
  if (!described.directoryId || !described.clientId || secret.length < MIN_SECRET) {
    return null;
  }
  return {
    directoryId: described.directoryId,
    clientId: described.clientId,
    clientSecret: secret,
  };
}

export function dattoRuntimeFromRow(row: Doc<"integrationConfigs">): DattoRuntime | null {
  const described = describeDattoRow(row);
  if (!row.enabled || described.problem || !described.apiUrl) {
    return null;
  }
  const secrets = parseDattoSecrets(openSecret(row.secretValue, "integration", row.tenantId));
  if (!secrets.apiKey || !secrets.apiSecret) {
    return null;
  }
  return {
    apiUrl: described.apiUrl,
    apiKey: secrets.apiKey,
    apiSecret: secrets.apiSecret,
  };
}

export function providerLabel(provider: DiscoveryProvider) {
  return EXTERNAL_SOURCE_LABELS[provider];
}
