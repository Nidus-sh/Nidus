/**
 * Self-service company signup (#99): the plan a new company starts on, the
 * subdomain rules `/start` checks as you type, and the abuse checks.
 * Convex (`signup.ts`) enforces all of it again; the web app only previews.
 */
import type { BillingInterval, PlanKey } from "./billing";
import { DEMO_COMPANY_SLUG, isCompanySlug, isReservedCompanySlug, normalizeCompanySlug } from "./company";
import { isCheckoutPlan, type CheckoutPlan } from "./stripe";

export const SIGNUP_TRIAL_DAYS = 14;
export const SIGNUP_TRIAL_PLAN = "business" as const satisfies PlanKey;

/** How long the emailed confirmation link works. */
export const SIGNUP_LINK_TTL_MS = 24 * 60 * 60 * 1000;

/**
 * What the owner picked on `/start`:
 * - `trial`: 14 days of Business, no card. The default.
 * - `free`: the Free plan, no card, no end date.
 * - `paid`: a paid plan. The company starts on Free and the owner lands on
 *   Stripe Checkout right after confirming; the webhook applies the plan.
 */
export type SignupPlanChoice =
  | { kind: "trial" }
  | { kind: "free" }
  | { kind: "paid"; plan: CheckoutPlan; interval: BillingInterval };

export function parseSignupPlan(value: unknown): SignupPlanChoice | null {
  if (!value || typeof value !== "object") return null;
  const raw = value as Record<string, unknown>;
  if (raw.kind === "trial") return { kind: "trial" };
  if (raw.kind === "free") return { kind: "free" };
  if (
    raw.kind === "paid" &&
    typeof raw.plan === "string" &&
    isCheckoutPlan(raw.plan) &&
    (raw.interval === "month" || raw.interval === "year")
  ) {
    return { kind: "paid", plan: raw.plan, interval: raw.interval };
  }
  return null;
}

/** The billing row a confirmed signup is provisioned with. */
export function signupBilling(choice: SignupPlanChoice, now: number): {
  plan: PlanKey;
  interval: BillingInterval;
  trialEndsAt: number | null;
} {
  if (choice.kind === "trial") {
    return { plan: SIGNUP_TRIAL_PLAN, interval: "month", trialEndsAt: now + SIGNUP_TRIAL_DAYS * 24 * 60 * 60 * 1000 };
  }
  // A paid pick pays now, so it starts on Free (no trial) until Stripe confirms the subscription.
  return { plan: "free", interval: choice.kind === "paid" ? choice.interval : "month", trialEndsAt: null };
}

/** The analytics properties for a choice: the plan the owner is heading for, and whether it is the trial. */
export function signupPlanProps(choice: SignupPlanChoice): { plan: PlanKey; trial: boolean } {
  if (choice.kind === "trial") return { plan: SIGNUP_TRIAL_PLAN, trial: true };
  if (choice.kind === "free") return { plan: "free", trial: false };
  return { plan: choice.plan, trial: false };
}

/** Where the new owner lands on their company host after confirming. */
export function signupLandingPath(choice: SignupPlanChoice) {
  if (choice.kind === "paid") {
    return `/admin/billing?checkout=start&plan=${choice.plan}&interval=${choice.interval}`;
  }
  return "/dashboard";
}

export type SlugCheck =
  | { ok: true; slug: string }
  | { ok: false; reason: "invalid" | "reserved"; message: string };

/** Format and reserved-name rules for a new subdomain. Whether it is taken needs the database. */
export function checkSignupSlug(value: string): SlugCheck {
  const slug = normalizeCompanySlug(value);
  if (isReservedCompanySlug(slug) || slug === DEMO_COMPANY_SLUG || slug.startsWith("xn--")) {
    return { ok: false, reason: "reserved", message: "That subdomain is reserved." };
  }
  if (slug.length < 2) {
    return { ok: false, reason: "invalid", message: "Use at least 2 characters." };
  }
  if (!isCompanySlug(slug)) {
    return {
      ok: false,
      reason: "invalid",
      message: "Use lowercase letters, numbers and hyphens, up to 40 characters, starting and ending with a letter or number.",
    };
  }
  return { ok: true, slug };
}

/** A subdomain suggestion from the company name: "Northwind Traders, Inc." → "northwind-traders-inc". */
export function suggestSlug(name: string) {
  return name
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40)
    .replace(/-+$/g, "");
}

/**
 * Throwaway inbox providers. Not exhaustive: it stops the casual case, and
 * the email confirmation and rate limits do the rest.
 */
export const DISPOSABLE_EMAIL_DOMAINS = [
  "10minutemail.com",
  "10minutemail.net",
  "20minutemail.com",
  "33mail.com",
  "anonaddy.me",
  "burnermail.io",
  "dispostable.com",
  "dropmail.me",
  "emailondeck.com",
  "fakeinbox.com",
  "fakemail.net",
  "getairmail.com",
  "getnada.com",
  "guerrillamail.biz",
  "guerrillamail.com",
  "guerrillamail.de",
  "guerrillamail.info",
  "guerrillamail.net",
  "guerrillamail.org",
  "guerrillamailblock.com",
  "harakirimail.com",
  "inboxbear.com",
  "incognitomail.org",
  "jetable.org",
  "mail.tm",
  "mailcatch.com",
  "maildrop.cc",
  "mailinator.com",
  "mailinator.net",
  "mailnesia.com",
  "mailpoof.com",
  "mintemail.com",
  "moakt.com",
  "mohmal.com",
  "mytemp.email",
  "nada.email",
  "sharklasers.com",
  "spam4.me",
  "spambox.us",
  "spamgourmet.com",
  "temp-mail.io",
  "temp-mail.org",
  "tempail.com",
  "tempinbox.com",
  "tempmail.com",
  "tempmail.dev",
  "tempmail.net",
  "tempmailo.com",
  "tempr.email",
  "throwawaymail.com",
  "trashmail.com",
  "trashmail.de",
  "trashmail.net",
  "yopmail.com",
  "yopmail.fr",
  "yopmail.net",
] as const;

const DISPOSABLE = new Set<string>(DISPOSABLE_EMAIL_DOMAINS);

export function emailDomain(email: string) {
  const at = email.lastIndexOf("@");
  return at < 0 ? "" : email.slice(at + 1).trim().toLowerCase().replace(/\.$/, "");
}

/** True for a throwaway inbox, including subdomains of one (`x.mailinator.com`). */
export function isDisposableEmail(email: string) {
  const domain = emailDomain(email);
  if (!domain) return false;
  const parts = domain.split(".");
  for (let i = 0; i < parts.length - 1; i += 1) {
    if (DISPOSABLE.has(parts.slice(i).join("."))) return true;
  }
  return false;
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Shape check for the owner's work email. */
export function plausibleSignupEmail(email: string) {
  const value = email.trim().toLowerCase();
  return value.length <= 120 && EMAIL.test(value);
}
