/**
 * PostHog analytics — client-side only, explicit events only.
 *
 * Privacy rules (see DECISIONS.md, "Analytics (PostHog)"):
 * - No key configured (VITE_POSTHOG_KEY unset) means a complete no-op.
 * - Autocapture and session recording are off; only the allow-listed
 *   events below are ever sent, with only the allow-listed properties.
 * - People are identified by the opaque Nidus user id only. The only
 *   tenant value sent is the company slug (as the `company` group key),
 *   plus the starting plan key and trial boolean on signup events. Never asset names, serials, emails, names,
 *   or free text.
 * - The platform operator console (/platform) is never tracked.
 */

export const ANALYTICS_EVENTS = [
  "signup_started",
  "signup_completed",
  "sign_in_succeeded",
  "asset_created",
  "user_added",
] as const;

export type AnalyticsEvent = (typeof ANALYTICS_EVENTS)[number];

export type SignInMethod = "password" | "microsoft" | "passkey" | "demo";

/** Plan keys from the shared catalog (copied: this file has no runtime imports). */
export type SignupPlanKey = "free" | "starter" | "team" | "business" | "enterprise";
const SIGNUP_PLANS: readonly SignupPlanKey[] = ["free", "starter", "team", "business", "enterprise"];

export type AnalyticsEventProps = {
  signup_started: { plan: SignupPlanKey; trial: boolean };
  signup_completed: { plan: SignupPlanKey; trial: boolean };
  sign_in_succeeded: { method: SignInMethod };
  asset_created: Record<string, never>;
  user_added: Record<string, never>;
};

const ALLOWED_PROPS: Record<AnalyticsEvent, readonly string[]> = {
  signup_started: ["plan", "trial"],
  signup_completed: ["plan", "trial"],
  sign_in_succeeded: ["method"],
  asset_created: [],
  user_added: [],
};

const SIGN_IN_METHODS: readonly SignInMethod[] = ["password", "microsoft", "passkey", "demo"];

export type AnalyticsClient = {
  capture: (event: string, properties?: Record<string, unknown>) => void;
  identify: (distinctId: string) => void;
  group: (groupType: string, groupKey: string, properties?: Record<string, unknown>) => void;
  reset?: () => void;
};

let client: AnalyticsClient | null = null;
let initPromise: Promise<boolean> | null = null;

export function isAnalyticsEvent(value: string): value is AnalyticsEvent {
  return (ANALYTICS_EVENTS as readonly string[]).includes(value);
}

export function isPlatformPath(pathname: string): boolean {
  return pathname === "/platform" || pathname.startsWith("/platform/");
}

function currentPathname(): string | null {
  return typeof window !== "undefined" ? window.location.pathname : null;
}

function onPlatformRoute(): boolean {
  const pathname = currentPathname();
  return pathname !== null && isPlatformPath(pathname);
}

function envValue(name: "VITE_POSTHOG_KEY" | "VITE_POSTHOG_HOST"): string | undefined {
  const env = (import.meta as { env?: Record<string, string | undefined> }).env;
  const value = env?.[name]?.trim();
  return value ? value : undefined;
}

export function posthogKey(): string | undefined {
  return envValue("VITE_POSTHOG_KEY");
}

export function posthogHost(): string {
  return envValue("VITE_POSTHOG_HOST") ?? "https://us.i.posthog.com";
}

function doNotTrackEnabled(): boolean {
  if (typeof navigator === "undefined") {
    return false;
  }
  const nav = navigator as Navigator & { doNotTrack?: string };
  const win = typeof window !== "undefined" ? (window as Window & { doNotTrack?: string }) : undefined;
  return nav.doNotTrack === "1" || win?.doNotTrack === "1";
}

/** Keep only allow-listed props; null when a value fails validation (fail closed, never send). */
function sanitizeProps<E extends AnalyticsEvent>(
  event: E,
  props: Record<string, unknown> | undefined,
): Record<string, unknown> | null {
  const out: Record<string, unknown> = {};
  for (const key of ALLOWED_PROPS[event]) {
    if (props && key in props) {
      out[key] = props[key];
    }
  }
  if (
    (event === "signup_started" || event === "signup_completed") &&
    (!SIGNUP_PLANS.includes(out.plan as SignupPlanKey) || typeof out.trial !== "boolean")
  ) {
    return null;
  }
  if (event === "sign_in_succeeded" && !SIGN_IN_METHODS.includes(out.method as SignInMethod)) {
    return null;
  }
  return out;
}

/**
 * Track an allow-listed event. Unknown events are rejected (they throw),
 * so a typo or a new unreviewed event cannot leak data. Without a
 * configured client (no key, server, DNT, /platform) this is a no-op.
 * Returns true only when an event was actually captured.
 */
export function track<E extends AnalyticsEvent>(
  event: E,
  ...rest: AnalyticsEventProps[E] extends Record<string, never>
    ? [props?: Record<string, never>]
    : [props: AnalyticsEventProps[E]]
): boolean {
  if (!isAnalyticsEvent(event as string)) {
    throw new Error(`Unknown analytics event: ${String(event)}`);
  }
  const props = sanitizeProps(event, rest[0] as Record<string, unknown> | undefined);
  if (!props || !client || onPlatformRoute()) {
    return false;
  }
  client.capture(event, props);
  return true;
}

/** Capture a manual $pageview for a pathname (query/hash are stripped). */
export function capturePageview(pathname: string): boolean {
  const path = pathname.split(/[?#]/, 1)[0] ?? pathname;
  if (!client || isPlatformPath(path)) {
    return false;
  }
  const origin = typeof window !== "undefined" ? window.location.origin : "";
  client.capture("$pageview", { $current_url: `${origin}${path}` });
  return true;
}

/**
 * Identify the signed-in user by opaque id only and set the company
 * group. Never pass email or name here.
 */
export function identifyAnalyticsUser(
  userId: string,
  companySlug: string,
  options?: { ssoAddon?: boolean },
): boolean {
  if (!client || onPlatformRoute() || !userId || !companySlug) {
    return false;
  }
  client.identify(userId);
  client.group(
    "company",
    companySlug,
    typeof options?.ssoAddon === "boolean" ? { ssoAddon: options.ssoAddon } : undefined,
  );
  return true;
}

/**
 * Initialise PostHog in the browser only. Safe to call on the server:
 * it returns false without touching the network or the SDK. Without
 * VITE_POSTHOG_KEY, with Do Not Track set, or on /platform routes, this
 * is a complete no-op.
 */
export function initAnalytics(): Promise<boolean> {
  if (typeof window === "undefined" || typeof document === "undefined") {
    return Promise.resolve(false);
  }
  if (client) {
    return Promise.resolve(true);
  }
  if (initPromise) {
    return initPromise;
  }
  if (onPlatformRoute()) {
    return Promise.resolve(false);
  }
  const key = posthogKey();
  if (!key || doNotTrackEnabled()) {
    return Promise.resolve(false);
  }
  initPromise = (async () => {
    const { default: posthog } = await import("posthog-js");
    posthog.init(key, {
      api_host: posthogHost(),
      autocapture: false,
      capture_pageview: false,
      capture_pageleave: false,
      disable_session_recording: true,
      respect_dnt: true,
      person_profiles: "identified_only",
    });
    client = {
      capture: (event, properties) => posthog.capture(event, properties),
      identify: (distinctId) => posthog.identify(distinctId),
      group: (groupType, groupKey, properties) => posthog.group(groupType, groupKey, properties),
      reset: () => posthog.reset(),
    };
    return true;
  })().catch(() => {
    initPromise = null;
    return false;
  });
  return initPromise;
}

/** Test seam: inject a fake client (or null) without loading the SDK. */
export function __setAnalyticsClientForTests(next: AnalyticsClient | null): void {
  client = next;
  initPromise = null;
}
