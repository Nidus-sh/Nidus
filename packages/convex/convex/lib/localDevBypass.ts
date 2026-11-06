import { LOCAL_DEV_ADMIN_EMAIL, LOCAL_DEV_OPERATOR_EMAIL } from "@itam/shared";
import { readSiteUrl } from "./entraSettings";

const LOCAL_EMAIL_PATHS = new Set(["/sign-in/email", "/sign-up/email"]);

export function isLocalAdminEmail(email: string | null | undefined) {
  return email?.trim().toLowerCase() === LOCAL_DEV_ADMIN_EMAIL;
}

export function isLocalOperatorEmail(email: string | null | undefined) {
  return email?.trim().toLowerCase() === LOCAL_DEV_OPERATOR_EMAIL;
}

/** True only for the fixed local operator while the localhost bypass is on. */
export function localDevOperatorAllowed(email: string | null | undefined) {
  return localDevBypassEnabled() && isLocalOperatorEmail(email);
}

/** Hostname only. A URL that merely contains the word localhost does not qualify. */
export function isLocalSiteUrl(siteUrl: string) {
  try {
    const url = new URL(siteUrl);
    return url.hostname === "localhost" || url.hostname === "127.0.0.1";
  } catch {
    return false;
  }
}

/**
 * Both conditions are required. The flag alone does nothing on a deployed
 * SITE_URL, and a local SITE_URL alone does not enable email sign-in.
 */
export function localDevBypassEnabled() {
  if (process.env.ITAM_LOCAL_DEV_BYPASS?.trim() !== "true") {
    return false;
  }
  const siteUrl = readSiteUrl();
  return siteUrl !== null && isLocalSiteUrl(siteUrl);
}

export function localAdminRefreshPlan(identity: { email?: string | null } | null) {
  if (!identity) {
    return "signed_out" as const;
  }
  if (localDevBypassEnabled() && isLocalAdminEmail(identity.email)) {
    return "local" as const;
  }
  return "entra" as const;
}

/**
 * When the bypass is on, email sign-in and sign-up accept only the preview
 * admin. Microsoft callback paths are left alone. When the bypass is off this
 * returns null and Better Auth keeps email/password disabled.
 */
export function localEmailAuthRejection(path: string, email: unknown) {
  if (!localDevBypassEnabled()) {
    return null;
  }
  const normalized = path.split("?")[0]?.replace(/\/$/, "") ?? "";
  if (!LOCAL_EMAIL_PATHS.has(normalized)) {
    return null;
  }
  if (typeof email === "string" && (isLocalAdminEmail(email) || isLocalOperatorEmail(email))) {
    return null;
  }
  return "Local email sign-in is only the preview admin account.";
}
