const ENTRA_GUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const BLOCKED_TENANT_ALIASES = new Set([
  "common",
  "organizations",
  "consumers",
]);

export function isEntraGuid(value: string): boolean {
  return ENTRA_GUID.test(value.trim());
}

export function isOrganizationTenantId(value: string | undefined): value is string {
  if (!value) {
    return false;
  }
  const trimmed = value.trim();
  if (BLOCKED_TENANT_ALIASES.has(trimmed.toLowerCase())) {
    return false;
  }
  return isEntraGuid(trimmed);
}

/** Whitespace and hyphens are removed so the same serial matches across sources. */
export function normalizeSerial(raw: string): string {
  return raw.trim().toUpperCase().replace(/[\s-]+/g, "");
}

export const MOBILE_SCHEME = "itam";

/** Proposed default until session-refresh policy is confirmed. */
export const MEMBERSHIP_REFRESH_MS = 15 * 60 * 1000;

export const DIRECTORY_GROUP_CAP = 500;
export const LIST_CAP = 50;
