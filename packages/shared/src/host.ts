import { isCompanySlug } from "./company";

export type HostResolution =
  | { kind: "apex" }
  | { kind: "platform" }
  | { kind: "company"; slug: string }
  | { kind: "ignored" };

const PLATFORM_LABELS = new Set(["platform", "admin"]);
const APEX_LABELS = new Set(["www", "app"]);

/** `decodeURIComponent` that returns null on malformed percent-encoding instead of throwing (#173). */
export function safeDecodeURIComponent(value: string): string | null {
  try {
    return decodeURIComponent(value);
  } catch {
    return null;
  }
}

function firstHost(value: string) {
  return value.split(",")[0]?.trim().toLowerCase() ?? "";
}

function queryValue(search: string, key: string) {
  const raw = search.startsWith("?") ? search.slice(1) : search;
  for (const part of raw.split("&")) {
    if (!part) {
      continue;
    }
    const eq = part.indexOf("=");
    const name = safeDecodeURIComponent(eq === -1 ? part : part.slice(0, eq));
    if (name === key) {
      // A malformed value counts as missing.
      return safeDecodeURIComponent(eq === -1 ? "" : part.slice(eq + 1));
    }
  }
  return null;
}

function hostnameOf(value: string) {
  const host = firstHost(value);
  if (!host) {
    return "";
  }
  if (host.startsWith("[")) {
    const end = host.indexOf("]");
    return end === -1 ? host : host.slice(0, end + 1);
  }
  return host.split(":")[0] ?? "";
}

/**
 * Map a browser Host to the marketing apex, the operator console, or a company.
 * One label under the apex is a company. Deeper names are ignored.
 */
export function resolveRequestHost(hostHeader: string, apexDomain: string): HostResolution {
  const host = hostnameOf(hostHeader);
  const apex = apexDomain.trim().toLowerCase().replace(/\.$/, "");
  if (!host || host === "localhost" || host === "127.0.0.1" || host === "[::1]") {
    return { kind: "apex" };
  }
  if (!apex) {
    return { kind: "ignored" };
  }
  if (host === apex) {
    return { kind: "apex" };
  }
  const suffix = `.${apex}`;
  if (!host.endsWith(suffix)) {
    return { kind: "ignored" };
  }
  const label = host.slice(0, -suffix.length);
  if (!label || label.includes(".")) {
    return { kind: "ignored" };
  }
  if (APEX_LABELS.has(label)) {
    return { kind: "apex" };
  }
  if (PLATFORM_LABELS.has(label)) {
    return { kind: "platform" };
  }
  if (!isCompanySlug(label)) {
    return { kind: "ignored" };
  }
  return { kind: "company", slug: label };
}

/**
 * On loopback, `previewHost` demos a subdomain without DNS.
 * `acme.nidus.localhost` resolves in browsers when the apex is `nidus.localhost`.
 * `acme.nidus.sh` is the production shape and needs DNS.
 */
export function resolveHostWithPreview(hostHeader: string, search: string, apexDomain: string): HostResolution {
  const direct = resolveRequestHost(hostHeader, apexDomain);
  if (direct.kind !== "apex") {
    return direct;
  }
  const host = hostnameOf(hostHeader);
  if (host !== "localhost" && host !== "127.0.0.1" && host !== "[::1]") {
    return direct;
  }
  const preview = queryValue(search, "previewHost");
  if (!preview) {
    return direct;
  }
  return resolveRequestHost(preview, apexDomain);
}
