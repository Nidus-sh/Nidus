/**
 * `fetch` for calls Convex makes to other services (Microsoft Graph, Intune,
 * Datto, Jamf, Kandji, Google, Freshdesk, Teams, Apple, Stripe, Resend, FCM).
 *
 * - Redirects are not followed (`redirect: "manual"`), so a saved URL that
 *   answers 302 cannot send Convex on to a private or plain-http address. A
 *   3xx answer reaches the caller as a failed (non-ok) response.
 * - Every call has a timeout, so a host that never answers cannot hold an
 *   action until Convex kills it.
 *
 * A caller can still pass its own `redirect` or `signal`. It reads
 * `globalThis.fetch` on each call so tests that stub `fetch` keep working.
 */
export const OUTBOUND_TIMEOUT_MS = 30_000;

export function outboundInit(init: RequestInit | undefined, timeoutMs = OUTBOUND_TIMEOUT_MS): RequestInit {
  return {
    ...init,
    redirect: init?.redirect ?? "manual",
    signal: init?.signal ?? AbortSignal.timeout(timeoutMs),
  };
}

export const outboundFetch: typeof fetch = (input, init) => globalThis.fetch(input, outboundInit(init));

/** Same as `outboundFetch` with a different timeout. */
export function outboundFetchWithin(timeoutMs: number): typeof fetch {
  return (input, init) => globalThis.fetch(input, outboundInit(init, timeoutMs));
}
