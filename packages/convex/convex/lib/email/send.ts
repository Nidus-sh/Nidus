import { DEMO_EMAIL_DOMAIN } from "@itam/shared";
import { localDevBypassEnabled } from "../localDevBypass";
import { emailOutbound, notifyDryRun } from "../notifyMode";
import { outboundFetch } from "../outbound";

export type EmailMessage = {
  to: string;
  subject: string;
  html: string;
  text: string;
  /** Resend `Idempotency-Key`: the same key within 24 hours sends once. */
  idempotencyKey?: string;
  /** Short ASCII label for Resend tags and our log (`password_reset`, `invite`, ...). */
  category: string;
  /** Printed with the dry-run line on a localhost bypass deployment only. */
  devLink?: string;
  /** Extra headers, such as `List-Unsubscribe` (see `unsubscribe.ts`). */
  headers?: Record<string, string>;
  /** Files sent with the message (Resend `attachments`), content in base64. */
  attachments?: Array<{ filename: string; contentBase64: string; contentType: string }>;
};

export type EmailResult =
  | { status: "sent"; id: string }
  | { status: "skipped"; reason: "not_configured" | "dry_run" | "no_address" }
  | { status: "failed"; reason: "rejected" | "network"; httpStatus?: number };

const MAX_ATTEMPTS = 3;

function validAddress(value: string) {
  return value.includes("@") && value.length <= 254 && !/\s/.test(value);
}

/** The public demo company's people (demo.ts): nothing a visitor does there sends mail. */
export function undeliverableAddress(value: string) {
  const domain = value.trim().toLowerCase().split("@").pop() ?? "";
  return domain === DEMO_EMAIL_DOMAIN || domain.endsWith(`.${DEMO_EMAIL_DOMAIN}`);
}

/** True when a real message would leave this deployment. */
export function emailReady() {
  return emailOutbound().configured && !emailDryRun();
}

/**
 * Notification dry-run (`ITAM_NOTIFY_DRY_RUN`, or the localhost bypass) also
 * stops email, so fixture addresses never bounce against the sending domain.
 * `ITAM_EMAIL_FORCE_SEND=true` sends anyway (manual testing on dev).
 */
function emailDryRun() {
  if (process.env.ITAM_EMAIL_FORCE_SEND?.trim() === "true") {
    return false;
  }
  return notifyDryRun() !== null;
}

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * One send through the configured provider (Resend JSON shape by default).
 * Retries 429 and 5xx with backoff, reusing the idempotency key so a retry
 * can never deliver twice. Never logs the body: it can carry links and codes.
 */
export async function sendEmail(message: EmailMessage): Promise<EmailResult> {
  const result = await deliver(message);
  reportProblem(message.category, result);
  return result;
}

/**
 * A misconfigured or failing provider must show up in the Convex log, not only
 * in `emailLog`. Category, reason and HTTP status only: never the recipient,
 * subject, body, or key.
 */
function reportProblem(category: string, result: EmailResult) {
  if (result.status === "failed") {
    const hint =
      result.httpStatus === 401 || result.httpStatus === 403
        ? " (check ITAM_EMAIL_API_KEY)"
        : result.httpStatus === 422
          ? " (check ITAM_EMAIL_FROM and the sending domain)"
          : "";
    console.error(`[email] ${category} failed: ${result.reason}${result.httpStatus ? ` ${result.httpStatus}` : ""}${hint}`);
  } else if (result.status === "skipped" && result.reason === "not_configured" && !localDevBypassEnabled()) {
    console.warn(`[email] ${category} not sent: email is not configured (ITAM_EMAIL_API_KEY / ITAM_EMAIL_FROM)`);
  }
}

async function deliver(message: EmailMessage): Promise<EmailResult> {
  if (!validAddress(message.to) || undeliverableAddress(message.to)) {
    return { status: "skipped", reason: "no_address" };
  }
  const outbound = emailOutbound();
  if (!outbound.configured) {
    return { status: "skipped", reason: "not_configured" };
  }
  if (emailDryRun()) {
    if (localDevBypassEnabled()) {
      console.log(`[email dry run] ${message.category} to ${message.to}: ${message.subject}${message.devLink ? ` ${message.devLink}` : ""}`);
    }
    return { status: "skipped", reason: "dry_run" };
  }
  const headers: Record<string, string> = {
    authorization: `Bearer ${outbound.apiKey}`,
    "content-type": "application/json",
  };
  if (message.idempotencyKey) {
    headers["idempotency-key"] = message.idempotencyKey.slice(0, 256);
  }
  const body = JSON.stringify({
    from: outbound.from,
    to: [message.to],
    subject: message.subject,
    html: message.html,
    text: message.text,
    tags: [{ name: "category", value: message.category.replace(/[^A-Za-z0-9_-]/g, "_").slice(0, 256) }],
    ...(message.headers ? { headers: message.headers } : {}),
    ...(message.attachments?.length
      ? {
          attachments: message.attachments.map((file) => ({
            filename: file.filename,
            content: file.contentBase64,
            content_type: file.contentType,
          })),
        }
      : {}),
  });
  let last: EmailResult = { status: "failed", reason: "network" };
  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt += 1) {
    try {
      const response = await outboundFetch(outbound.url, { method: "POST", headers, body });
      const raw = await response.text();
      if (response.ok) {
        let id = "";
        try {
          const parsed = JSON.parse(raw) as { id?: unknown };
          id = typeof parsed.id === "string" ? parsed.id.trim() : "";
        } catch {
          id = "";
        }
        return id ? { status: "sent", id } : { status: "failed", reason: "rejected", httpStatus: response.status };
      }
      last = { status: "failed", reason: "rejected", httpStatus: response.status };
      if (response.status !== 429 && response.status < 500) {
        return last;
      }
    } catch {
      last = { status: "failed", reason: "network" };
    }
    if (attempt < MAX_ATTEMPTS) {
      await sleep(400 * 3 ** (attempt - 1));
    }
  }
  return last;
}
