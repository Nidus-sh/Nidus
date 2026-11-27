import { convexQuery } from "@convex-dev/react-query";
import { api } from "@itam/convex/api";
import { SIGNUP_TRIAL_DAYS } from "@itam/shared";
import { useQuery, type QueryClient } from "@tanstack/react-query";
import { convexIsPlaceholder } from "~/lib/utils";

/**
 * Whether public signup is open (Platform → Settings → Signup, then
 * `ITAM_SIGNUP_ENABLED`). False while loading or unknown, so the closed
 * wording shows until the server says otherwise.
 */
export function useSignupOpen() {
  const { data } = useQuery(convexQuery(api.system.signupAvailable, convexIsPlaceholder() ? "skip" : {}));
  return data?.enabled === true;
}

/**
 * Warm `useSignupOpen` before render. The server render awaits it so the first
 * paint already shows the right button ("Start free trial" or "Request
 * access") instead of swapping it after hydration and shifting the layout.
 */
export async function prefetchSignupOpen(queryClient: QueryClient) {
  if (convexIsPlaceholder()) {
    return;
  }
  const pending = queryClient.ensureQueryData(convexQuery(api.system.signupAvailable, {})).catch(() => undefined);
  if (typeof window === "undefined") {
    await pending;
  }
}

/**
 * The marketing site's main button: "Start free trial" while signup is open,
 * "Request access" (Contact) while it is closed. Closing signup brings
 * Request access back everywhere.
 */
export function useSignupCta() {
  const open = useSignupOpen();
  return open
    ? ({ open, to: "/start", label: "Start free trial", hint: `${SIGNUP_TRIAL_DAYS} days of Business, no card` } as const)
    : ({ open, to: "/contact", label: "Request access", hint: null } as const);
}
