import { entraRegistrationRedirectUris, isEntraGuid, isOrganizationTenantId } from "@itam/shared";
import type { Doc } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import { itamError } from "./errors";
import { openSecret } from "./secretBox";

type Reader = QueryCtx | MutationCtx;

export const DEFAULT_ENTRA_AUTHORITY = "https://login.microsoftonline.com";

export const DEFAULT_ENTRA_SCOPES = [
  "openid",
  "profile",
  "email",
  "offline_access",
  "User.Read",
  "GroupMember.Read.All",
] as const;

const SCOPE_TOKEN = /^[A-Za-z0-9._/-]+$/;
const MIN_CLIENT_SECRET_LENGTH = 8;
const MAX_CLIENT_SECRET_LENGTH = 512;

export const INVALID_ENTRA_SETTINGS_MESSAGE =
  "Saved Entra settings are invalid. An admin must correct them in Nidus before sign-in can continue.";

export type ReadyEntraConfig = {
  tenantId: string;
  clientId: string;
  clientSecret: string;
  authority: string;
  scopes: string[];
  updatedAt: number | null;
  clientSecretUpdatedAt: number | null;
};

export type EntraAuthMaterial =
  | { status: "ready"; source: "database" | "environment"; config: ReadyEntraConfig }
  | { status: "missing" }
  | { status: "invalid" };

export type PublicEntraSettings = {
  source: "database" | "environment" | "unconfigured";
  tenantId: string | null;
  clientId: string | null;
  authority: string;
  scopes: string[];
  clientSecretConfigured: boolean;
  clientSecretLast4: string | null;
  clientSecretUpdatedAt: number | null;
  updatedAt: number | null;
  redirectUri: string | null;
  /** Every exact Web redirect URI this company's Entra app must allow. */
  redirectUris: string[];
  problem: string | null;
};

type SecretChange = "set" | "unchanged" | "cleared";

type ParsedRow =
  | { status: "ready"; config: ReadyEntraConfig }
  | {
      status: "invalid";
      problem: string;
      tenantId: string | null;
      clientId: string | null;
      authority: string;
      scopes: string[];
      clientSecret: string | null;
      clientSecretUpdatedAt: number | null;
    };

export function readSiteUrl() {
  const siteUrl = process.env.SITE_URL?.trim() ?? "";
  if (!siteUrl.startsWith("http://") && !siteUrl.startsWith("https://")) {
    return null;
  }
  return siteUrl.endsWith("/") ? siteUrl.slice(0, -1) : siteUrl;
}

export function redirectUriForSite(siteUrl: string | null) {
  return siteUrl ? `${siteUrl}/api/auth/callback/microsoft` : null;
}

export function redactClientSecret(secret: string | null | undefined): {
  clientSecret: "set" | "cleared";
  clientSecretLast4: string | null;
} {
  if (!secret) {
    return { clientSecret: "cleared", clientSecretLast4: null };
  }
  return {
    clientSecret: "set",
    clientSecretLast4: secret.length >= MIN_CLIENT_SECRET_LENGTH ? secret.slice(-4) : null,
  };
}

export function auditEntraSnapshot(input: {
  tenantId: string | null;
  clientId: string | null;
  authority: string | null;
  scopes: string[] | null;
  clientSecret: string | null;
}) {
  const redacted = redactClientSecret(input.clientSecret);
  const snapshot = {
    tenantId: input.tenantId,
    clientId: input.clientId,
    authority: input.authority,
    scopes: input.scopes,
    clientSecret: redacted.clientSecret,
    clientSecretLast4: redacted.clientSecretLast4,
  };
  assertSecretOmitted(snapshot, input.clientSecret);
  return snapshot;
}

export async function resolveOrganizationTenant(ctx: Reader): Promise<
  | { status: "ready"; tenantId: string; source: "database" | "environment" }
  | { status: "missing" }
  | { status: "invalid" }
> {
  const row = await newestEntraRow(ctx);
  if (row) {
    const parsed = parseEntraRow(row);
    const tenantId = parsed.status === "ready" ? parsed.config.tenantId : parsed.tenantId;
    if (tenantId && isOrganizationTenantId(tenantId)) {
      return { status: "ready", tenantId, source: "database" };
    }
    return { status: "invalid" };
  }
  const tenantId = readEnvTenantId();
  if (!tenantId) {
    return { status: "missing" };
  }
  return { status: "ready", tenantId, source: "environment" };
}

export async function loadEntraAuthMaterial(ctx: Reader): Promise<EntraAuthMaterial> {
  const rows = await ctx.db
    .query("integrationConfigs")
    .withIndex("by_provider", (q) => q.eq("provider", "entra"))
    .take(8);
  if (rows.length > 1) {
    return { status: "invalid" };
  }
  const row = await newestEntraRow(ctx);
  if (row) {
    const parsed = parseEntraRow(row);
    if (parsed.status !== "ready") {
      return { status: "invalid" };
    }
    return { status: "ready", source: "database", config: parsed.config };
  }
  const env = readEnvMicrosoftConfig();
  if (!env) {
    return { status: "missing" };
  }
  return { status: "ready", source: "environment", config: env };
}

export async function describeEntraSettings(
  ctx: Reader,
  company?: Doc<"tenants"> | null,
  apexDomain?: string,
): Promise<PublicEntraSettings> {
  const siteUrl = readSiteUrl();
  const redirectUri = redirectUriForSite(siteUrl);
  const redirectUris = entraRegistrationRedirectUris({
    apexDomain: apexDomain ?? "",
    slug: company?.slug ?? null,
    siteUrl,
  });
  const row = company ? await entraRowForCompany(ctx, company._id) : await newestEntraRow(ctx);
  if (!row) {
    const env = readEnvMicrosoftConfig();
    const directoryMatches =
      !company ||
      (company.entraDirectoryId !== undefined &&
        env !== null &&
        company.entraDirectoryId.toLowerCase() === env.tenantId.toLowerCase());
    if (env && directoryMatches) {
      return publicSettings({
        source: "environment",
        tenantId: env.tenantId,
        clientId: env.clientId,
        authority: env.authority,
        scopes: env.scopes,
        clientSecret: env.clientSecret,
        clientSecretUpdatedAt: null,
        updatedAt: null,
        redirectUri,
        redirectUris,
        problem: null,
      });
    }
    const tenantId = readEnvTenantId();
    const clientId = readEnvClientId();
    if ((tenantId || clientId) && directoryMatches) {
      return publicSettings({
        source: "environment",
        tenantId,
        clientId,
        authority: DEFAULT_ENTRA_AUTHORITY,
        scopes: [...DEFAULT_ENTRA_SCOPES],
        clientSecret: null,
        clientSecretUpdatedAt: null,
        updatedAt: null,
        redirectUri,
        redirectUris,
        problem: null,
      });
    }
    return publicSettings({
      source: "unconfigured",
      tenantId: null,
      clientId: null,
      authority: DEFAULT_ENTRA_AUTHORITY,
      scopes: [...DEFAULT_ENTRA_SCOPES],
      clientSecret: null,
      clientSecretUpdatedAt: null,
      updatedAt: null,
      redirectUri,
      redirectUris,
      problem: null,
    });
  }

  const parsed = parseEntraRow(row);
  if (parsed.status === "ready") {
    return publicSettings({
      source: "database",
      tenantId: parsed.config.tenantId,
      clientId: parsed.config.clientId,
      authority: parsed.config.authority,
      scopes: parsed.config.scopes,
      clientSecret: parsed.config.clientSecret,
      clientSecretUpdatedAt: parsed.config.clientSecretUpdatedAt,
      updatedAt: row.updatedAt,
      redirectUri,
      redirectUris,
      problem: null,
    });
  }

  return publicSettings({
    source: "database",
    tenantId: parsed.tenantId,
    clientId: parsed.clientId,
    authority: parsed.authority,
    scopes: parsed.scopes,
    clientSecret: parsed.clientSecret,
    clientSecretUpdatedAt: parsed.clientSecretUpdatedAt,
    updatedAt: row.updatedAt,
    redirectUri,
    redirectUris,
    problem: parsed.problem,
  });
}

export async function entraRowForCompany(ctx: Reader, companyId: Doc<"tenants">["_id"]) {
  const rows = await ctx.db
    .query("integrationConfigs")
    .withIndex("by_company_and_provider", (q) =>
      q.eq("tenantId", companyId).eq("provider", "entra"),
    )
    .take(5);
  rows.sort((left, right) => right.updatedAt - left.updatedAt);
  return rows[0] ?? null;
}

export async function loadEntraAuthMaterialForCompany(
  ctx: Reader,
  slug: string,
): Promise<EntraAuthMaterial> {
  const company = await ctx.db
    .query("tenants")
    .withIndex("by_slug", (q) => q.eq("slug", slug.trim().toLowerCase()))
    .unique();
  if (!company || company.status !== "active") {
    return { status: "missing" };
  }
  const row = await entraRowForCompany(ctx, company._id);
  if (row) {
    const parsed = parseEntraRow(row);
    if (parsed.status !== "ready") {
      return { status: "invalid" };
    }
    return { status: "ready", source: "database", config: parsed.config };
  }
  const env = readEnvMicrosoftConfig();
  if (
    env &&
    company.entraDirectoryId &&
    company.entraDirectoryId.toLowerCase() === env.tenantId.toLowerCase()
  ) {
    return { status: "ready", source: "environment", config: env };
  }
  return { status: "missing" };
}

export async function newestEntraRow(ctx: Reader) {
  const rows = await ctx.db
    .query("integrationConfigs")
    .withIndex("by_provider", (q) => q.eq("provider", "entra"))
    .take(5);
  rows.sort((left, right) => right.updatedAt - left.updatedAt);
  return rows[0] ?? null;
}

export function normalizeEntraWrite(
  args: {
    tenantId: string;
    clientId: string;
    clientSecret?: string;
    authority?: string;
    scopes?: string[];
  },
  existing: ParsedRow | null,
  now: number,
) {
  const tenantId = args.tenantId.trim();
  if (!isOrganizationTenantId(tenantId)) {
    throw itamError(
      "BAD_REQUEST",
      "Entra tenant id must be the organization directory GUID. common, organizations, and consumers are not allowed.",
    );
  }
  const clientId = args.clientId.trim();
  if (!isEntraGuid(clientId)) {
    throw itamError("BAD_REQUEST", "Entra application client id must be a GUID.");
  }

  const existingSecret = existing
    ? existing.status === "ready"
      ? existing.config.clientSecret
      : existing.clientSecret
    : null;
  const existingSecretUpdatedAt = existing
    ? existing.status === "ready"
      ? existing.config.clientSecretUpdatedAt
      : existing.clientSecretUpdatedAt
    : null;
  const providedSecret = args.clientSecret?.trim() ?? "";
  let clientSecret: string;
  let clientSecretChange: SecretChange;
  let clientSecretUpdatedAt: number;
  if (providedSecret) {
    if (
      providedSecret.length < MIN_CLIENT_SECRET_LENGTH ||
      providedSecret.length > MAX_CLIENT_SECRET_LENGTH
    ) {
      throw itamError(
        "BAD_REQUEST",
        `Client secret must be between ${MIN_CLIENT_SECRET_LENGTH} and ${MAX_CLIENT_SECRET_LENGTH} characters.`,
      );
    }
    if (existingSecret && providedSecret === existingSecret) {
      clientSecret = existingSecret;
      clientSecretChange = "unchanged";
      clientSecretUpdatedAt = existingSecretUpdatedAt ?? now;
    } else {
      clientSecret = providedSecret;
      clientSecretChange = "set";
      clientSecretUpdatedAt = now;
    }
  } else if (existingSecret) {
    clientSecret = existingSecret;
    clientSecretChange = "unchanged";
    clientSecretUpdatedAt = existingSecretUpdatedAt ?? now;
  } else {
    throw itamError(
      "BAD_REQUEST",
      "Enter the client secret to save Entra settings. Leave it blank only after a secret is already saved.",
    );
  }

  const existingAuthority = existing
    ? existing.status === "ready"
      ? existing.config.authority
      : existing.authority
    : null;
  const authority = normalizeAuthority(
    args.authority?.trim() ? args.authority : (existingAuthority ?? DEFAULT_ENTRA_AUTHORITY),
  );
  const existingScopes = existing
    ? existing.status === "ready"
      ? existing.config.scopes
      : scopesOrNull(existing.scopes)
    : null;
  const scopes = normalizeScopes(args.scopes ?? existingScopes ?? [...DEFAULT_ENTRA_SCOPES]);

  return {
    tenantId,
    clientId,
    clientSecret,
    authority,
    scopes,
    clientSecretUpdatedAt,
    clientSecretChange,
    settingsJson: JSON.stringify({
      tenantId,
      clientId,
      authority,
      scopes,
      clientSecretUpdatedAt,
    }),
  };
}

export function parseEntraRow(row: Doc<"integrationConfigs">): ParsedRow {
  const updatedAt = row.updatedAt;
  const clientSecret = openSecret(row.secretValue, "integration", row.tenantId)?.trim() || null;
  const fallback = {
    tenantId: null as string | null,
    clientId: null as string | null,
    authority: DEFAULT_ENTRA_AUTHORITY,
    scopes: [...DEFAULT_ENTRA_SCOPES],
    clientSecret,
    clientSecretUpdatedAt: null as number | null,
  };
  let parsed: unknown;
  try {
    parsed = JSON.parse(row.settingsJson);
  } catch {
    return { status: "invalid", problem: "Entra settings could not be read.", ...fallback };
  }
  if (!parsed || typeof parsed !== "object") {
    return { status: "invalid", problem: "Entra settings could not be read.", ...fallback };
  }
  const record = parsed as Record<string, unknown>;
  const tenantId = typeof record.tenantId === "string" ? record.tenantId.trim() : "";
  const clientId = typeof record.clientId === "string" ? record.clientId.trim() : "";
  const authority =
    typeof record.authority === "string" && record.authority.trim()
      ? stripTrailingSlash(record.authority.trim())
      : DEFAULT_ENTRA_AUTHORITY;
  const scopes = Array.isArray(record.scopes)
    ? record.scopes.filter((scope): scope is string => typeof scope === "string")
    : [...DEFAULT_ENTRA_SCOPES];
  const clientSecretUpdatedAt =
    typeof record.clientSecretUpdatedAt === "number" ? record.clientSecretUpdatedAt : null;
  const partial = {
    tenantId: tenantId || null,
    clientId: clientId || null,
    authority,
    scopes,
    clientSecret,
    clientSecretUpdatedAt,
  };
  if (!isOrganizationTenantId(tenantId)) {
    return { status: "invalid", problem: "Saved tenant id is not an organization GUID.", ...partial };
  }
  if (!isEntraGuid(clientId)) {
    return { status: "invalid", problem: "Saved application client id is not a GUID.", ...partial };
  }
  if (!clientSecret || clientSecret.length < MIN_CLIENT_SECRET_LENGTH) {
    return { status: "invalid", problem: "Saved client secret is missing.", ...partial };
  }
  if (authority !== DEFAULT_ENTRA_AUTHORITY) {
    return {
      status: "invalid",
      problem: "Saved authority is not https://login.microsoftonline.com.",
      ...partial,
    };
  }
  if (!scopesIncludeRequired(scopes)) {
    return { status: "invalid", problem: "Saved scopes are missing a required Graph scope.", ...partial };
  }
  return {
    status: "ready",
    config: {
      tenantId,
      clientId,
      clientSecret,
      authority,
      scopes,
      updatedAt,
      clientSecretUpdatedAt,
    },
  };
}

export function readEnvTenantId() {
  const tenantId = process.env.MICROSOFT_TENANT_ID?.trim() ?? "";
  return isOrganizationTenantId(tenantId) ? tenantId : null;
}

export function readEnvClientId() {
  const clientId = process.env.MICROSOFT_CLIENT_ID?.trim() ?? "";
  return isEntraGuid(clientId) ? clientId : null;
}

export function readEnvMicrosoftConfig(): ReadyEntraConfig | null {
  const tenantId = readEnvTenantId();
  const clientId = readEnvClientId();
  const clientSecret = process.env.MICROSOFT_CLIENT_SECRET?.trim() ?? "";
  if (!tenantId || !clientId) {
    return null;
  }
  if (clientSecret.length < MIN_CLIENT_SECRET_LENGTH || clientSecret.length > MAX_CLIENT_SECRET_LENGTH) {
    return null;
  }
  return {
    tenantId,
    clientId,
    clientSecret,
    authority: DEFAULT_ENTRA_AUTHORITY,
    scopes: [...DEFAULT_ENTRA_SCOPES],
    updatedAt: null,
    clientSecretUpdatedAt: null,
  };
}

function publicSettings(input: {
  source: PublicEntraSettings["source"];
  tenantId: string | null;
  clientId: string | null;
  authority: string;
  scopes: string[];
  clientSecret: string | null;
  clientSecretUpdatedAt: number | null;
  updatedAt: number | null;
  redirectUri: string | null;
  redirectUris: string[];
  problem: string | null;
}): PublicEntraSettings {
  const redacted = redactClientSecret(input.clientSecret);
  const settings: PublicEntraSettings = {
    source: input.source,
    tenantId: input.tenantId,
    clientId: input.clientId,
    authority: input.authority,
    scopes: input.scopes,
    clientSecretConfigured: redacted.clientSecret === "set",
    clientSecretLast4: redacted.clientSecretLast4,
    clientSecretUpdatedAt: input.clientSecretUpdatedAt,
    updatedAt: input.updatedAt,
    redirectUri: input.redirectUri,
    redirectUris: input.redirectUris,
    problem: input.problem,
  };
  assertSecretOmitted(settings, input.clientSecret);
  return settings;
}

function assertSecretOmitted(value: unknown, secret: string | null) {
  if (!secret || secret.length < MIN_CLIENT_SECRET_LENGTH) {
    return;
  }
  if (JSON.stringify(value).includes(secret)) {
    throw itamError("MISCONFIGURED", "Entra settings could not be shown.");
  }
}

function normalizeAuthority(value: string) {
  const authority = stripTrailingSlash(value.trim());
  if (authority !== DEFAULT_ENTRA_AUTHORITY) {
    throw itamError("BAD_REQUEST", "Authority must be https://login.microsoftonline.com.");
  }
  return authority;
}

function normalizeScopes(scopes: string[]) {
  const cleaned: string[] = [];
  const seen = new Set<string>();
  for (const scope of scopes) {
    const token = scope.trim();
    if (!token || seen.has(token)) {
      continue;
    }
    if (!SCOPE_TOKEN.test(token) || token.length > 80) {
      throw itamError("BAD_REQUEST", "Entra scopes contain an unsupported value.");
    }
    seen.add(token);
    cleaned.push(token);
  }
  if (cleaned.length === 0 || cleaned.length > 20) {
    throw itamError("BAD_REQUEST", "Entra scopes must list the required Graph permissions.");
  }
  if (!scopesIncludeRequired(cleaned)) {
    throw itamError(
      "BAD_REQUEST",
      "Entra scopes must include openid, profile, email, offline_access, User.Read, and GroupMember.Read.All.",
    );
  }
  return cleaned;
}

function scopesIncludeRequired(scopes: string[]) {
  const seen = new Set(scopes);
  return DEFAULT_ENTRA_SCOPES.every((scope) => seen.has(scope));
}

function scopesOrNull(scopes: string[]) {
  return scopesIncludeRequired(scopes) ? scopes : null;
}

function stripTrailingSlash(value: string) {
  let authority = value;
  while (authority.endsWith("/")) {
    authority = authority.slice(0, -1);
  }
  return authority;
}
