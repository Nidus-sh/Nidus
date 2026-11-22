/** Reserved for the localhost preview admin. Not a customer company. */
export const LOCAL_PREVIEW_SLUG = "local-preview";

/**
 * The public demo company (`demo.nidus.sh`), launched from the marketing site.
 * Not in RESERVED_COMPANY_SLUGS: the host must still route to it. Provisioning
 * refuses the slug instead (`requireSlug`), so only `demo:provision` makes it.
 */
export const DEMO_COMPANY_SLUG = "demo";

/**
 * The App Review account in the demo company (demo.ts). It signs in with a
 * password and gets the normal app: no demo banner, tour or "Exit demo".
 */
export const DEMO_REVIEW_EMAIL = "apple@nidus.sh";

/** Every person in the demo company has an address here. Email to it is never sent. */
export const DEMO_EMAIL_DOMAIN = "acme.example";

/** Default product name. Tenant `brandName` still overrides this on a company host. */
export const PRODUCT_NAME = "Nidus";

/**
 * Apex used when platform settings and `ITAM_APEX_DOMAIN` / `VITE_APEX_DOMAIN` are empty.
 * Local company hosts set the env to `nidus.localhost`.
 */
export const DEFAULT_APEX_DOMAIN = "nidus.sh";

/** Graphite + amber. Before 2026-11-06 the defaults were #143531 / #1f8a7b (see `LEGACY_DEFAULT_*`). */
export const DEFAULT_PRIMARY_COLOR = "#18181b";
export const DEFAULT_ACCENT_COLOR = "#f59e0b";
/** The pre-2026-11-06 teal defaults; `tenants.migrateLegacyDefaultColors` moves untouched tenants off them. */
export const LEGACY_DEFAULT_PRIMARY_COLOR = "#143531";
export const LEGACY_DEFAULT_ACCENT_COLOR = "#1f8a7b";

/** OAuth `state` → company slug is only needed for the Microsoft round trip. */
export const OAUTH_STATE_TTL_MS = 15 * 60 * 1000;

const SLUG = /^[a-z0-9](?:[a-z0-9-]{0,38}[a-z0-9])?$/;
const HEX = /^#[0-9a-fA-F]{6}$/;

/**
 * Labels that cannot become a customer company.
 * `www` and `app` stay on the marketing apex. `platform` and `admin` are
 * operator-console aliases. The rest are held for DNS, auth, and product routes.
 */
export const RESERVED_COMPANY_SLUGS = [
  LOCAL_PREVIEW_SLUG,
  "account",
  "admin",
  "api",
  "app",
  "assets",
  "auth",
  "billing",
  "blog",
  "cdn",
  "console",
  "dashboard",
  "dev",
  "docs",
  "email",
  "ftp",
  "help",
  "login",
  "mail",
  "mx",
  "nidus",
  "ns",
  "ns1",
  "ns2",
  "oauth",
  "platform",
  "preview",
  "root",
  "security",
  "sign-in",
  "signup",
  "smtp",
  "sso",
  "staging",
  "start",
  "static",
  "status",
  "support",
  "test",
  "webhooks",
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

/** Canonical `#rrggbb` for `#rgb`, `#rrggbb`, or the same without `#`. */
export function normalizeHexColor(value: string): string | null {
  const match = /^#?([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.exec(value.trim());
  if (!match) {
    return null;
  }
  const hex =
    match[1].length === 3
      ? match[1]
          .split("")
          .map((channel) => channel + channel)
          .join("")
      : match[1];
  return `#${hex.toLowerCase()}`;
}
