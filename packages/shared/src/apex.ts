import {
  DEFAULT_APEX_DOMAIN,
  isCompanySlug,
  normalizeCompanySlug,
} from "./company";
import { resolveRequestHost } from "./host";
import { sanitizeReturnPath } from "./return-path";
import { canonicalApex, operatorAuthOriginPatterns } from "./passkey";
import { companyUrl } from "./tenets";

export const MICROSOFT_CALLBACK_PATH = "/api/auth/callback/microsoft";

const APEX_MARKETING_LABELS = ["www", "app"] as const;

export function apexIsLocal(apex: string) {
  return apex === "localhost" || apex.endsWith(".localhost") || apex === "127.0.0.1";
}

export function deploymentApex(apexDomain: string) {
  return canonicalApex(apexDomain) || DEFAULT_APEX_DOMAIN;
}

/**
 * Hosts Better Auth may use as the OAuth base URL.
 * One label under the apex is a company. Loopback and `*.localhost` stay allowed
 * so local preview does not need production DNS.
 */
export function authAllowedHosts(apexDomain: string) {
  const apex = deploymentApex(apexDomain);
  return [
    apex,
    `${apex}:*`,
    `*.${apex}`,
    `*.${apex}:*`,
    "localhost",
    "localhost:*",
    "127.0.0.1",
    "127.0.0.1:*",
    "[::1]",
    "[::1]:*",
    "*.localhost",
    "*.localhost:*",
  ];
}

/**
 * Cookie Domain for a public apex so a session started on nidus.sh is sent to
 * acme.nidus.sh. Loopback and `*.localhost` stay host-only; browsers reject a
 * parent Domain on those names.
 */
export function authCookieDomain(apexDomain: string) {
  const apex = canonicalApex(apexDomain);
  if (!apex || apexIsLocal(apex)) {
    return undefined;
  }
  return apex;
}

export function requestHostname(hostHeader: string) {
  const host = hostHeader.split(",")[0]?.trim().toLowerCase() ?? "";
  if (!host) {
    return "";
  }
  if (host.startsWith("[")) {
    const end = host.indexOf("]");
    return end === -1 ? host : host.slice(1, end);
  }
  return host.split(":")[0] ?? "";
}

/** Domain attribute for the company slug cookie. Unset on loopback. */
export function companyCookieDomain(requestHost: string, apexDomain: string) {
  const domain = authCookieDomain(apexDomain);
  if (!domain) {
    return undefined;
  }
  const host = requestHostname(requestHost);
  if (host === domain || host.endsWith(`.${domain}`)) {
    return domain;
  }
  return undefined;
}

/**
 * Origins Better Auth may redirect to after Microsoft sign-in.
 * Operator hosts stay explicit. Company hosts use a one-label wildcard.
 * Passkey ceremonies still reject company hosts on their own check.
 */
export function deploymentTrustedOrigins(apexDomain: string) {
  const apex = deploymentApex(apexDomain);
  const patterns = new Set(operatorAuthOriginPatterns(apex));
  const schemes = apexIsLocal(apex) ? ["http", "https"] : ["https"];
  for (const scheme of schemes) {
    patterns.add(`${scheme}://${apex}`);
    patterns.add(`${scheme}://${apex}:*`);
    patterns.add(`${scheme}://*.${apex}`);
    patterns.add(`${scheme}://*.${apex}:*`);
  }
  return [...patterns];
}

export function microsoftRedirectUri(origin: string) {
  const trimmed = origin.trim().replace(/\/+$/, "");
  if (!trimmed.startsWith("http://") && !trimmed.startsWith("https://")) {
    return null;
  }
  return `${trimmed}${MICROSOFT_CALLBACK_PATH}`;
}

/**
 * Exact Web redirect URIs for one company's Entra app registration.
 * Microsoft does not accept a wildcard hostname. The flow's redirect URI is
 * the host that starts sign-in (`x-forwarded-host`), so both the apex and the
 * company host have to be listed. `SITE_URL` is the fallback and the Expo origin.
 */
export function entraRegistrationRedirectUris(input: {
  apexDomain: string;
  slug?: string | null;
  siteUrl?: string | null;
}) {
  const apex = deploymentApex(input.apexDomain);
  const scheme = apexIsLocal(apex) ? "http" : "https";
  const uris: string[] = [];
  const add = (origin: string | null | undefined) => {
    if (!origin) {
      return;
    }
    const uri = microsoftRedirectUri(origin);
    if (uri && !uris.includes(uri)) {
      uris.push(uri);
    }
  };
  add(input.siteUrl);
  add(`${scheme}://${apex}`);
  for (const label of APEX_MARKETING_LABELS) {
    add(`${scheme}://${label}.${apex}`);
  }
  const slug = input.slug ? normalizeCompanySlug(input.slug) : "";
  if (slug && isCompanySlug(slug)) {
    add(companyUrl(slug, apex, input.siteUrl));
  }
  return uris;
}

/** Where Microsoft sign-in should land. Same host when already on the company. */
export function signInCallbackUrl(input: {
  slug: string;
  apexDomain: string;
  pageUrl: string;
  returnTo?: unknown;
}) {
  const returnPath = sanitizeReturnPath(input.returnTo);
  let page: URL;
  try {
    page = new URL(input.pageUrl);
  } catch {
    return returnPath;
  }
  const slug = normalizeCompanySlug(input.slug);
  const apex = deploymentApex(input.apexDomain);
  if (!slug || !isCompanySlug(slug)) {
    return `${page.origin}${returnPath}`;
  }
  const resolved = resolveRequestHost(page.host, apex);
  if (resolved.kind === "company" && resolved.slug === slug) {
    return `${page.origin}${returnPath}`;
  }
  const target = new URL(companyUrl(slug, apex, page.origin));
  return `${target.origin}${returnPath}`;
}
