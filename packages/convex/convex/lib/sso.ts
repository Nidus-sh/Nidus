import type { Doc } from "../_generated/dataModel";

/**
 * Whether the paid Entra SSO add-on is enabled for a company.
 * Explicit `ssoAddonEnabled` wins. For companies created before the field
 * existed, a stored Entra directory id means SSO was already configured,
 * so they are treated as enabled and nobody is locked out. No backfill
 * migration is required; an admin save of Entra settings stamps `true`.
 */
export function ssoAddonEnabled(company: Pick<Doc<"tenants">, "ssoAddonEnabled" | "entraDirectoryId">) {
  if (typeof company.ssoAddonEnabled === "boolean") {
    return company.ssoAddonEnabled;
  }
  return Boolean(company.entraDirectoryId?.trim());
}

/** SSO is configured once a directory id is saved for the company. */
export function ssoConfigured(company: Pick<Doc<"tenants">, "entraDirectoryId">) {
  return Boolean(company.entraDirectoryId?.trim());
}

/**
 * Decision (DECISIONS.md, SSO add-on): once SSO is enabled and configured,
 * non-owner users sign in with Microsoft only. Password sign-in stays
 * available until then (including add-on requested but not yet configured),
 * and the owner email+TOTP recovery path is always separate.
 */
export function passwordSignInEnabled(company: Doc<"tenants">) {
  return !(ssoAddonEnabled(company) && ssoConfigured(company));
}

export function microsoftSignInEnabled(company: Doc<"tenants">) {
  return ssoAddonEnabled(company);
}
