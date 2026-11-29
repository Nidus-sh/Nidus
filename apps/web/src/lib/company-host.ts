import { pinCompany, requestHost } from "./company-pin";
import { DEFAULT_APEX_DOMAIN, resolveHostWithPreview, resolveRequestHost, type HostResolution } from "@itam/shared";

export { requestHost };

/** Apex used by this web build. Convex settings are the source of truth after sign-in. */
export function apexFromEnv() {
  const value = import.meta.env.VITE_APEX_DOMAIN;
  return typeof value === "string" && value.trim() ? value.trim().toLowerCase() : DEFAULT_APEX_DOMAIN;
}

export function resolveBrowserHost(host: string, search: string): HostResolution {
  return resolveHostWithPreview(host, search, apexFromEnv());
}

export function companySlugFromBrowser() {
  if (typeof window === "undefined") {
    return "";
  }
  const resolved = resolveBrowserHost(window.location.host, window.location.search);
  return resolved.kind === "company" ? resolved.slug : "";
}

/**
 * Pin an `/api/auth/*` request to the company its host names. On a company
 * subdomain the `x-itam-company` header and `itam_company` cookie always match
 * the subdomain, whatever the client sent. Apex requests pass through unchanged.
 */
export function stampCompanyHost(request: Request) {
  const resolved = resolveRequestHost(requestHost(request), apexFromEnv());
  return resolved.kind === "company" ? pinCompany(request, resolved.slug) : request;
}

/** The marketing home on the apex: absolute from a company host, "/" when already on the apex or loopback. */
export function marketingHomeUrl() {
  if (typeof window === "undefined") return "/";
  const kind = resolveBrowserHost(window.location.host, window.location.search).kind;
  if (kind !== "company" && kind !== "platform") return "/";
  const port = window.location.port ? `:${window.location.port}` : "";
  return `${window.location.protocol}//${apexFromEnv()}${port}/`;
}
