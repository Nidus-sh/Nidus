/**
 * `/start`'s form logic (#99), kept free of React and of value imports from
 * @itam/shared so node's test runner can load it. Convex `signup.ts` checks
 * everything again; this is for instant feedback.
 */
import type { BillingInterval, CheckoutPlan, SignupPlanChoice } from "@itam/shared";
import { localPasswordProblem } from "./password-policy.ts";

export type PlanPick = "trial" | "free" | CheckoutPlan;

export type SignupForm = {
  name: string;
  slug: string;
  ownerName: string;
  email: string;
  password: string;
  pick: PlanPick;
  interval: BillingInterval;
};

/** What `signup.check` returned for the current subdomain, or undefined while it loads. */
export type SlugCheckResult =
  | { status: "available" | "taken" | "reserved" | "invalid"; message: string; url: string | null; signupEnabled: boolean }
  | undefined;

export type SignupField = "name" | "slug" | "ownerName" | "email" | "password" | "plan";

export function planChoice(pick: PlanPick, interval: BillingInterval): SignupPlanChoice {
  if (pick === "trial") return { kind: "trial" };
  if (pick === "free") return { kind: "free" };
  return { kind: "paid", plan: pick, interval };
}

/** Same as `suggestSlug` in @itam/shared (copied so this file has no runtime imports). */
export function slugFromName(name: string) {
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

/** What a typed subdomain becomes: lowercase, spaces and underscores as hyphens. */
export function cleanSlugInput(value: string) {
  return value.toLowerCase().replace(/[\s_]+/g, "-").replace(/[^a-z0-9-]/g, "").slice(0, 40);
}

export type SlugHint = { tone: "muted" | "ok" | "bad"; text: string };

export function slugHint(slug: string, check: SlugCheckResult, checkedSlug: string): SlugHint {
  if (!slug) return { tone: "muted", text: "Letters, numbers and hyphens. This is your company's web address." };
  if (!check || checkedSlug !== slug) return { tone: "muted", text: "Checking…" };
  if (check.status === "available") return { tone: "ok", text: `${check.url ?? slug} is available.` };
  return { tone: "bad", text: check.message };
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Problems with the form as typed, by field. Empty when it can be sent. */
export function signupProblems(form: SignupForm, check: SlugCheckResult, checkedSlug: string): Partial<Record<SignupField, string>> {
  const problems: Partial<Record<SignupField, string>> = {};
  const name = form.name.trim();
  if (name.length < 2 || name.length > 80) problems.name = "Company name must be 2–80 characters.";
  if (!form.slug) problems.slug = "Choose a subdomain.";
  else if (check && checkedSlug === form.slug && check.status !== "available") problems.slug = check.message;
  const owner = form.ownerName.trim();
  if (owner.length < 2 || owner.length > 80) problems.ownerName = "Your name must be 2–80 characters.";
  const email = form.email.trim().toLowerCase();
  if (!EMAIL.test(email) || email.length > 120) problems.email = "Enter a valid work email.";
  const password = localPasswordProblem(form.password, email || null);
  if (password) problems.password = password;
  return problems;
}

/** The send button is live only with a clean form and a subdomain the server just said is free. */
export function canSubmit(form: SignupForm, check: SlugCheckResult, checkedSlug: string) {
  return (
    Object.keys(signupProblems(form, check, checkedSlug)).length === 0 &&
    check?.signupEnabled === true &&
    check.status === "available" &&
    checkedSlug === form.slug
  );
}

/** The body for `POST /api/auth/signup/request`. */
export function signupRequestBody(form: SignupForm) {
  return {
    name: form.name.trim(),
    slug: form.slug,
    ownerName: form.ownerName.trim(),
    email: form.email.trim().toLowerCase(),
    password: form.password,
    plan: planChoice(form.pick, form.interval),
  };
}
