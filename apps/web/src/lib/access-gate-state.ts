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
