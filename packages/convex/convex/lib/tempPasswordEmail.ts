import { DEFAULT_ACCENT_COLOR, DEFAULT_PRIMARY_COLOR } from "@itam/shared";
import { sendEmail } from "./email/send";
import { temporaryPasswordEmail } from "./email/templates";

export type TempPasswordDelivery =
  | { delivery: "email" }
  | { delivery: "shown"; reason: "email_not_configured" | "email_failed" | "dry_run" };

/**
 * Emails a temporary password when ITAM_EMAIL_API_KEY and ITAM_EMAIL_FROM are
 * set. Otherwise the caller shows it once in the operator console. The
 * password is never logged here: errors are reduced to a reason code.
 */
export async function sendTemporaryPasswordEmail(input: {
  to: string;
  companyName: string;
  signInUrl: string | null;
  slug: string;
  password: string;
  reason: "provisioned" | "reset";
}): Promise<TempPasswordDelivery> {
  const rendered = temporaryPasswordEmail(
    { name: input.companyName, primaryColor: DEFAULT_PRIMARY_COLOR, accentColor: DEFAULT_ACCENT_COLOR },
    { signInUrl: input.signInUrl, slug: input.slug, password: input.password, reason: input.reason },
  );
  const result = await sendEmail({ to: input.to, ...rendered, category: "temporary_password" });
  if (result.status === "sent") {
    return { delivery: "email" };
  }
  if (result.status === "skipped") {
    return { delivery: "shown", reason: result.reason === "dry_run" ? "dry_run" : result.reason === "not_configured" ? "email_not_configured" : "email_failed" };
  }
  return { delivery: "shown", reason: "email_failed" };
}
