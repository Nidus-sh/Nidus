/** Reserved for the localhost preview admin. Not a customer company. */
export const LOCAL_PREVIEW_SLUG = "local-preview";

export const DEFAULT_PRIMARY_COLOR = "#143531";
export const DEFAULT_ACCENT_COLOR = "#1f8a7b";

/** OAuth `state` → company slug is only needed for the Microsoft round trip. */
export const OAUTH_STATE_TTL_MS = 15 * 60 * 1000;

const SLUG = /^[a-z0-9](?:[a-z0-9-]{0,38}[a-z0-9])?$/;
const HEX = /^#[0-9a-fA-F]{6}$/;

/**
 * Labels that cannot become a customer company. `www` and `app` stay on the
 * marketing apex. `platform` and `admin` are the operator console.
 */
export const RESERVED_COMPANY_SLUGS = [
  LOCAL_PREVIEW_SLUG,
  "admin",
  "api",
  "app",
  "assets",
  "mail",
  "platform",
  "sign-in",
  "signup",
  "start",
  "static",
  "www",
] as const;

const RESERVED = new Set<string>(RESERVED_COMPANY_SLUGS);

export function normalizeCompanySlug(value: string) {
  return value.trim().toLowerCase();
}

export function isReservedCompanySlug(value: string) {
  return RESERVED.has(normalizeCompanySlug(value));
}

export function isCompanySlug(value: string) {
  const slug = normalizeCompanySlug(value);
  return SLUG.test(slug) && !RESERVED.has(slug);
}

export function isHexColor(value: string) {
  return HEX.test(value.trim());
}
