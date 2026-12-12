import { isAssetsAppHost, resolveHostWithPreview } from "./host";

const OPERATOR_LABELS = ["www", "app", "platform", "admin"] as const;

export type PasskeyCeremony =
  | { ok: true; origin: string; rpId: string; hostKind: "apex" | "platform" }
  | { ok: false };

function apexIsLocal(apex: string) {
  return apex === "localhost" || apex.endsWith(".localhost") || apex === "127.0.0.1";
}

export function canonicalApex(apexDomain: string) {
  const apex = apexDomain.trim().toLowerCase().replace(/\.$/, "");
  if (
    !apex ||
    apex.length > 253 ||
    apex.includes("*") ||
    apex.includes("?") ||
    apex.includes("/") ||
    apex.includes(" ") ||
    apex.includes(":")
  ) {
    return "";
  }
  return apex;
}

/**
 * Better Auth trusted-origin patterns for the operator console.
 * Company subdomains are omitted so a customer host cannot pass the cookie check.
 */
export function operatorAuthOriginPatterns(apexDomain: string) {
  const apex = canonicalApex(apexDomain);
  if (!apex) {
    return [];
  }
  const local = apexIsLocal(apex);
  const schemes = local ? ["http", "https"] : ["https"];
  const hosts = [apex, ...OPERATOR_LABELS.map((label) => `${label}.${apex}`)];
  if (local) {
    hosts.push("localhost", "127.0.0.1", "[::1]");
  }
  const patterns: string[] = [];
  for (const scheme of schemes) {
    for (const host of hosts) {
      patterns.push(`${scheme}://${host}`, `${scheme}://${host}:*`);
    }
  }
  return patterns;
}

function loopback(host: string) {
  return host === "localhost" || host === "127.0.0.1" || host === "[::1]";
}

/**
 * WebAuthn origin and relying party id for a company user's passkey.
 * Company subdomains and the apex (where the company is picked by slug) are
 * accepted; the relying party is the apex so one passkey works on both.
 * Operator hosts, unknown hosts, and http on a public apex fail closed.
 * The server still binds every credential to one company and user.
 */
export function resolveCompanyPasskeyCeremony(input: {
  origin: string;
  search?: string;
  apexDomain: string;
}): PasskeyCeremony {
  const apex = canonicalApex(input.apexDomain);
  if (!apex || input.origin.length > 300) {
    return { ok: false };
  }
  let url: URL;
  try {
    url = new URL(input.origin);
  } catch {
    return { ok: false };
  }
  if (url.origin !== input.origin || url.username || url.password) {
    return { ok: false };
  }
  const host = url.hostname.toLowerCase();
  const localName = loopback(host) || host.endsWith(".localhost");
  if (url.protocol === "http:") {
    if (!localName) {
      return { ok: false };
    }
  } else if (url.protocol !== "https:") {
    return { ok: false };
  }
  if (loopback(host) && !apexIsLocal(apex)) {
    return { ok: false };
  }
  const resolved = resolveHostWithPreview(host, input.search ?? "", apex);
  if (resolved.kind !== "apex" && resolved.kind !== "company" && !isAssetsAppHost(host, apex)) {
    return { ok: false };
  }
  let rpId = "";
  if (loopback(host)) {
    rpId = "localhost";
  } else if (host === apex || host.endsWith(`.${apex}`)) {
    rpId = apex;
  }
  if (!rpId) {
    return { ok: false };
  }
  return { ok: true, origin: url.origin, rpId, hostKind: "apex" };
}

/**
 * WebAuthn origin and relying party id for an operator ceremony.
 * Unknown hosts, customer companies, and http on a public apex fail closed.
 * Loopback (`localhost`, `?previewHost=`) is accepted only while the apex is local.
 */
export function resolvePasskeyCeremony(input: {
  origin: string;
  search?: string;
  apexDomain: string;
}): PasskeyCeremony {
  const apex = canonicalApex(input.apexDomain);
  if (!apex || input.origin.length > 300) {
    return { ok: false };
  }
  let url: URL;
  try {
    url = new URL(input.origin);
  } catch {
    return { ok: false };
  }
  if (url.origin !== input.origin || url.username || url.password) {
    return { ok: false };
  }
  const host = url.hostname.toLowerCase();
  const localName = loopback(host) || host.endsWith(".localhost");
  if (url.protocol === "http:") {
    if (!localName) {
      return { ok: false };
    }
  } else if (url.protocol !== "https:") {
    return { ok: false };
  }
  if (loopback(host) && !apexIsLocal(apex)) {
    return { ok: false };
  }
  const resolved = resolveHostWithPreview(host, input.search ?? "", apex);
  if (resolved.kind !== "apex" && resolved.kind !== "platform") {
    return { ok: false };
  }
  let rpId = "";
  if (loopback(host)) {
    rpId = "localhost";
  } else if (host === apex || host.endsWith(`.${apex}`)) {
    rpId = apex;
  }
  if (!rpId) {
    return { ok: false };
  }
  return { ok: true, origin: url.origin, rpId, hostKind: resolved.kind };
}
