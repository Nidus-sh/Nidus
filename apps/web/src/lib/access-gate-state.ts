export type AccessStatus = "signed_out" | "pending" | "denied" | "allowed" | "password_change_required";

export type AccessGateDecision = "loading" | "signed-out" | "continue";

/**
 * Decide what the access gate may conclude from the current signals.
 * A `signed_out` query result is only trusted once Convex auth has
 * finished loading and reports no session: on a full page load the
 * query can resolve before the session attaches and briefly looks
 * signed out for a signed-in user.
 *
 * An `allowed` result is trusted even while the browser's Convex auth is
 * still attaching: only a session the server verified can produce it, and
 * the server render prefetches it so the app shell paints on the first
 * frame instead of a centered "Checking your company role" placeholder.
 */
export function accessGateDecision(input: {
  authLoading: boolean;
  isAuthenticated: boolean;
  accessStatus: AccessStatus | undefined;
}): AccessGateDecision {
  if (input.accessStatus === "allowed") {
    return "continue";
  }
  if (input.authLoading || input.accessStatus === undefined) {
    return "loading";
  }
  if (input.accessStatus === "signed_out") {
    return input.isAuthenticated ? "loading" : "signed-out";
  }
  return "continue";
}

/** At most one recovery reload per this window, so a bad state cannot loop. */
export const REVOKED_SESSION_RELOAD_WINDOW_MS = 30_000;

/**
 * The server says this tab's Convex token belongs to a session that no longer
 * exists. If the browser's cookie still holds a live session (a password
 * change moved this device to a new one), reload so the page gets a token for
 * it. Otherwise the device was signed out: drop the cookie.
 */
export function revokedSessionAction(input: {
  cookieSessionLive: boolean;
  lastReloadAt: number | null;
  now: number;
}): "reload" | "sign-out" {
  if (!input.cookieSessionLive) {
    return "sign-out";
  }
  if (input.lastReloadAt !== null && input.now - input.lastReloadAt < REVOKED_SESSION_RELOAD_WINDOW_MS) {
    return "sign-out";
  }
  return "reload";
}

/**
 * The Convex client rejects an action when the websocket drops mid-call (tab
 * backgrounded, phone asleep, network change, deploy reconnect). Actions are
 * never retried by the client, so the gate retries these itself.
 */
export function isTransientRefreshError(message: string) {
  return /connection lost while action was in flight|failed to fetch|network ?error|load failed|websocket/i.test(message);
}

/** Background group-refresh retry delays (ms). */
export const REFRESH_RETRY_DELAYS_MS = [2_000, 6_000] as const;

/**
 * What to do after the background group refresh threw. A dropped connection is
 * retried; once retries run out it only surfaces when the person has no access
 * yet. Someone already allowed keeps working on their current roles and the next
 * app load checks again, so a flaky connection never shows a warning card.
 */
export function backgroundRefreshFailure(input: {
  message: string;
  attempt: number;
  accessStatus: AccessStatus | undefined;
}): { action: "retry"; delayMs: number } | { action: "ignore" } | { action: "show"; message: string } {
  if (isTransientRefreshError(input.message)) {
    const delayMs = REFRESH_RETRY_DELAYS_MS[input.attempt];
    if (delayMs !== undefined) return { action: "retry", delayMs };
    if (input.accessStatus === "allowed") return { action: "ignore" };
  }
  return { action: "show", message: cleanRefreshError(input.message) };
}

/** Drops Convex's "[CONVEX A(entra:refreshMyAccess)]" / "[Request ID: …] Server Error" wrapping and "Called by client". */
export function cleanRefreshError(message: string) {
  const cleaned = message
    .replace(/\[CONVEX [A-Z]\([^)]*\)\]\s*/g, "")
    .replace(/\[Request ID: [^\]]*\]\s*/g, "")
    .replace(/^Server Error\s*/i, "")
    .replace(/^Uncaught (Convex)?Error:\s*/i, "")
    .replace(/\s*Called by client\s*$/i, "")
    .trim();
  if (isTransientRefreshError(cleaned)) {
    return "The connection dropped while checking your groups. Check again, or sign out and back in.";
  }
  return cleaned || "Access check failed.";
}
