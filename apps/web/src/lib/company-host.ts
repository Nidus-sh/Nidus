import { DEFAULT_APEX_DOMAIN, resolveHostWithPreview, resolveRequestHost, type HostResolution } from "@itam/shared";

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

/** Stamp the company header the auth client already sends, using the request host. */
export function stampCompanyHost(request: Request) {
  const url = new URL(request.url);
  const host = request.headers.get("x-forwarded-host") || request.headers.get("host") || url.host;
  const resolved = resolveRequestHost(host, apexFromEnv());
  if (resolved.kind !== "company") {
    return request;
  }
  const headers = new Headers(request.headers);
  if (!headers.get("x-itam-company")) {
    headers.set("x-itam-company", resolved.slug);
  }
  const cookie = headers.get("cookie") ?? "";
  if (!/(?:^|;\s*)itam_company=/.test(cookie)) {
    headers.set(
      "cookie",
      cookie ? `${cookie}; itam_company=${encodeURIComponent(resolved.slug)}` : `itam_company=${encodeURIComponent(resolved.slug)}`,
    );
  }
  return new Request(request, { headers });
}

/** The marketing home on the apex: absolute from a company host, "/" when already on the apex or loopback. */
export function marketingHomeUrl() {
  if (typeof window === "undefined") return "/";
  const kind = resolveBrowserHost(window.location.host, window.location.search).kind;
  if (kind !== "company" && kind !== "platform") return "/";
  const port = window.location.port ? `:${window.location.port}` : "";
  return `${window.location.protocol}//${apexFromEnv()}${port}/`;
}
