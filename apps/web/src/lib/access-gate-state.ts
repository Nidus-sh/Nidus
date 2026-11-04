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
