import { emailOutbound, notifyDryRun } from "./notifyMode";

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
  const dryRun = notifyDryRun();
  if (dryRun) {
    return { delivery: "shown", reason: "dry_run" };
  }
  const outbound = emailOutbound();
  if (!outbound.configured) {
    return { delivery: "shown", reason: "email_not_configured" };
  }
  const where = input.signInUrl ?? `the Nidus sign-in page (company "${input.slug}")`;
  const opening =
    input.reason === "provisioned"
      ? `A Nidus workspace was created for ${input.companyName}, and you are its owner.`
      : `A platform operator issued a new temporary password for your ${input.companyName} owner account.`;
  try {
    const response = await fetch(outbound.url, {
      method: "POST",
      headers: {
        authorization: `Bearer ${outbound.apiKey}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({
        from: outbound.from,
        to: input.to,
        subject: `Finish setting up ${input.companyName} on Nidus`,
        text: [
          opening,
          "",
          `Sign in at ${where} with this email address and the temporary password below.`,
          `Company: ${input.slug}`,
          `Temporary password: ${input.password}`,
          "",
          "You will be asked to choose a new password right after you sign in. The temporary password stops working once you do.",
        ].join("\n"),
      }),
    });
    return response.ok ? { delivery: "email" } : { delivery: "shown", reason: "email_failed" };
  } catch {
    return { delivery: "shown", reason: "email_failed" };
  }
}
