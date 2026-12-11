/**
 * Checks for data the app did not write itself: what a person types, what
 * the server sends and links other apps open. Pure functions (no React
 * Native imports) so `safety.test.ts` runs them under vitest (#175).
 */

/** A company slug as it may appear in a host name: `a-z`, `0-9` and inner dashes, at most 63 characters. */
export function cleanCompanySlug(value: string) {
  return value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-]/g, "")
    .replace(/^-+/, "")
    .slice(0, 63)
    .replace(/-+$/, "");
}

const EMAIL = /^[^\s@<>()[\]\\,;:"'/?#&%]+@[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)+$/i;

/** A `mailto:` link for a server-supplied address, or null when it is not a plain email address. */
export function mailtoUrl(email: string | null | undefined) {
  const value = (email ?? "").trim();
  if (!value || value.length > 254 || !EMAIL.test(value)) return null;
  return `mailto:${value}`;
}

/** The only host whose https links the app acts on (signup confirm, Microsoft sign-in return). */
export const APP_LINK_HOST = "nidus.sh";

/** The URL when it is `https://nidus.sh` with exactly `pathname`, else null. */
export function trustedAppLink(url: string, pathname: string): URL | null {
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== "https:" || parsed.hostname !== APP_LINK_HOST || parsed.port !== "") return null;
    if (parsed.username || parsed.password) return null;
    return parsed.pathname === pathname ? parsed : null;
  } catch {
    return null;
  }
}

/** The token in a `https://nidus.sh/start/confirm?token=…` link, or null for any other URL. */
export function signupToken(url: string) {
  const parsed = trustedAppLink(url, "/start/confirm");
  const token = parsed?.searchParams.get("token");
  return token && token.length >= 20 && token.length <= 128 && /^[\w-]+$/.test(token) ? token : null;
}

/**
 * Whether a Microsoft sign-in returned to the callback the app asked for:
 * the https callback on nidus.sh in production, the `nidus://sso` scheme in dev.
 */
export function isSsoCallback(url: string, expected: string) {
  if (expected.startsWith("https://")) return trustedAppLink(url, new URL(expected).pathname) !== null;
  try {
    const parsed = new URL(url);
    const want = new URL(expected);
    return parsed.protocol === want.protocol && parsed.host === want.host;
  } catch {
    return false;
  }
}

/** Whether `url` is a Microsoft sign-in return (custom scheme or nidus.sh App/Universal Link). */
export function isAnySsoCallback(url: string) {
  return isSsoCallback(url, "nidus://sso") || isSsoCallback(url, "https://nidus.sh/mobile/sso/callback");
}

/** Whether a system path handed to Expo Router's `+native-intent` is a Microsoft sign-in return. */
export function isSsoCallbackPath(path: string) {
  if (isAnySsoCallback(path)) return true;
  const pathname = path.split(/[?#]/, 1)[0];
  return pathname === "/sso" || pathname === "sso" || pathname === "/mobile/sso/callback";
}

/** A failed request the person or the app called off (leaving a screen, typing on). Not shown as an error. */
export function isCancelled(error: unknown) {
  if (!error || typeof error !== "object") return false;
  const name = (error as { name?: unknown }).name;
  if (name === "AbortError" || name === "CanceledError") return true;
  const code = (error as { code?: unknown }).code;
  return code === "ERR_CANCELED" || code === "CANCELLED";
}

/**
 * Whether a failure ends the session. Only 401 does: 403 means this person
 * may not do that one thing, and a network failure or 5xx is temporary.
 */
export function endsSession(error: unknown) {
  return !!error && typeof error === "object" && (error as { status?: unknown }).status === 401;
}

/**
 * Runs `work` once for callers that arrive while it is running: after a token
 * expires, every request that starts together shares one refresh.
 */
export function singleFlight<T>(work: () => Promise<T>): () => Promise<T> {
  let running: Promise<T> | null = null;
  return () => {
    if (!running) {
      running = work().finally(() => {
        running = null;
      });
    }
    return running;
  };
}

/** Where a stock count in progress is kept: one per person per backend (`backend:userId`). */
export function countDraftKey(account: string) {
  return `nidus.countDraft.${account}`;
}

/** Drops the oldest entries of a cache object so it holds at most `max` (insertion order is age). */
export function boundCache<T>(cache: Record<string, T>, max: number): Record<string, T> {
  const keys = Object.keys(cache);
  if (keys.length <= max) return cache;
  const kept: Record<string, T> = {};
  for (const key of keys.slice(keys.length - max)) kept[key] = cache[key];
  return kept;
}
