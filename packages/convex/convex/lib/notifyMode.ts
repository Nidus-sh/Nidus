import { localDevBypassEnabled } from "./localDevBypass";

const DEFAULT_EMAIL_URL = "https://api.resend.com/emails";

/** `fail` wins over the localhost preview bypass. Otherwise bypass uses fixtures. */
export function notifyDryRun(): "fixtures" | "fail" | null {
  const mode = process.env.ITAM_NOTIFY_DRY_RUN?.trim();
  if (mode === "fail") {
    return "fail";
  }
  if (mode === "fixtures" || localDevBypassEnabled()) {
    return "fixtures";
  }
  return null;
}

export function emailOutbound() {
  const apiKey = process.env.ITAM_EMAIL_API_KEY?.trim() ?? "";
  const from = process.env.ITAM_EMAIL_FROM?.trim() ?? "";
  const url = (process.env.ITAM_EMAIL_API_URL?.trim() || DEFAULT_EMAIL_URL).trim();
  return {
    configured: apiKey.length > 0 && from.includes("@") && url.startsWith("https://"),
    apiKey,
    from,
    url,
  };
}

/** No push provider yet. The native iOS app will send through APNs. */
export function pushConfigured() {
  return false;
}
