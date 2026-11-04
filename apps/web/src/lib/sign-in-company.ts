import type { HostResolution } from "@itam/shared";

/**
 * The company slug the sign-in page starts with. An explicit `?company=`
 * wins; a blank one falls back to the company host, so the server render and
 * the first browser paint agree and the slug field never flashes empty.
 */
export function initialSignInCompany(searchCompany: string | undefined, host: HostResolution | undefined) {
  const explicit = searchCompany?.trim() ?? "";
  if (explicit) {
    return explicit;
  }
  return host?.kind === "company" ? host.slug : "";
}

/** Search params for a sign-in redirect: the host's company (never blank on a company host) and the return path. */
export function signInRedirectSearch(host: HostResolution | undefined, returnTo: string): { company?: string; redirect: string } {
  return host?.kind === "company" ? { company: host.slug, redirect: returnTo } : { redirect: returnTo };
}
