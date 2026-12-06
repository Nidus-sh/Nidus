import type { ContactSubmission, ContactValidation } from "../../../../packages/shared/src/contact.ts";

/** Default recipient when CONTACT_TO_EMAIL is unset (empty disables email sending). */
export const DEFAULT_CONTACT_TO = "";
/** Sender on the nidus.sh routing domain, unless CONTACT_FROM_EMAIL overrides it. */
export const DEFAULT_CONTACT_FROM = "hello@nidus.sh";

export const CONTACT_BODY_MAX_BYTES = 16 * 1024;

export type ContactMail = {
  to: string;
  from: { email: string; name: string };
  replyTo: { email: string; name: string };
  subject: string;
  text: string;
  html: string;
};

export type ContactResult =
  | { ok: true; stored: boolean; emailed: boolean }
  | { ok: false; field?: string; message: string };

export type ContactDeps = {
  validate: (input: Record<string, unknown>) => ContactValidation;
  /** Per-IP limiter. Returns true when the request may continue. */
  allow: (key: string) => Promise<boolean>;
  store: (value: ContactSubmission) => Promise<{ id: string; deliveryToken: string }>;
  recordDelivery: (id: string, deliveryToken: string, sent: boolean, error?: string) => Promise<void>;
  /** Sends the notification email, or throws. Null when no mail binding exists. */
  send: ((mail: ContactMail) => Promise<void>) | null;
  to: string;
  from: string;
  log: (message: string, detail?: Record<string, unknown>) => void;
};

function escapeHtml(value: string) {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export function buildContactMail(value: ContactSubmission, to: string, from: string, submittedAt: Date): ContactMail {
  const rows: Array<[string, string]> = [
    ["Name", value.name],
    ["Work email", value.email],
    ["Company", value.company],
    ["IT team size", value.teamSize || "Not given"],
    ["Single sign-on", value.ssoInterest ? "Interested in Microsoft Entra SSO" : "Not needed yet"],
    ["Submitted", submittedAt.toISOString()],
  ];
  const message = value.message || "(no message)";
  const text = [...rows.map(([label, field]) => `${label}: ${field}`), "", message, "", "Reply to this email to answer them."].join("\n");
  const html = [
    "<table cellpadding=\"4\" style=\"border-collapse:collapse;font-family:sans-serif;font-size:14px\">",
    ...rows.map(([label, field]) => `<tr><th align="left" style="padding-right:16px">${escapeHtml(label)}</th><td>${escapeHtml(field)}</td></tr>`),
    "</table>",
    `<p style="font-family:sans-serif;font-size:14px;white-space:pre-wrap">${escapeHtml(message)}</p>`,
    "<p style=\"font-family:sans-serif;font-size:12px;color:#666\">Reply to this email to answer them.</p>",
  ].join("");
  return {
    to,
    from: { email: from, name: "Nidus website" },
    replyTo: { email: value.email, name: value.name },
    // Subjects are a single line; names were already collapsed to one line.
    subject: `Nidus access request: ${value.company}`.slice(0, 200),
    text,
    html,
  };
}

function errorText(error: unknown) {
  if (error && typeof error === "object") {
    const code = "code" in error && typeof error.code === "string" ? error.code : "";
    const message = "message" in error && typeof error.message === "string" ? error.message : "";
    return [code, message].filter(Boolean).join(": ") || "Unknown error";
  }
  return String(error);
}

/** Message a Convex `BAD_REQUEST` carries, so validation and rate limit text reaches the visitor. */
export function convexBadRequest(error: unknown) {
  if (error && typeof error === "object" && "data" in error) {
    const data = (error as { data: unknown }).data;
    if (data && typeof data === "object" && "code" in data && "message" in data && data.code === "BAD_REQUEST") {
      return String(data.message);
    }
  }
  return null;
}

/**
 * Handles one contact form POST: honeypot, per-IP limit, validation, storage,
 * then a best-effort email. A stored message counts as success even when the
 * email cannot be sent, because the operator console lists every submission.
 */
export async function handleContact(body: unknown, clientKey: string, deps: ContactDeps): Promise<{ status: number; result: ContactResult }> {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return { status: 400, result: { ok: false, message: "Send the form fields as JSON." } };
  }
  const input = body as Record<string, unknown>;
  // Honeypot: people never see this field, so anything in it is a bot. Pretend it worked.
  if (typeof input.website === "string" && input.website.trim() !== "") {
    deps.log("contact.honeypot");
    return { status: 200, result: { ok: true, stored: false, emailed: false } };
  }
  if (!(await deps.allow(clientKey))) {
    return { status: 429, result: { ok: false, message: "Too many messages from your network. Please wait a minute and try again." } };
  }
  const checked = deps.validate(input);
  if (!checked.ok) {
    return { status: 400, result: { ok: false, field: checked.field, message: checked.message } };
  }
  let stored: { id: string; deliveryToken: string };
  try {
    stored = await deps.store(checked.value);
  } catch (error) {
    const message = convexBadRequest(error);
    if (message) {
      return { status: 429, result: { ok: false, message } };
    }
    deps.log("contact.store_failed", { error: errorText(error) });
    return { status: 502, result: { ok: false, message: "We could not save your message." } };
  }
  if (!deps.send || !deps.to.trim()) {
    deps.log(deps.send ? "contact.no_recipient" : "contact.no_mail_binding");
    await deps
      .recordDelivery(
        stored.id,
        stored.deliveryToken,
        false,
        deps.send ? "CONTACT_TO_EMAIL not configured" : "No mail binding configured",
      )
      .catch(() => undefined);
    return { status: 200, result: { ok: true, stored: true, emailed: false } };
  }
  try {
    await deps.send(buildContactMail(checked.value, deps.to, deps.from, new Date()));
    await deps.recordDelivery(stored.id, stored.deliveryToken, true).catch(() => undefined);
    return { status: 200, result: { ok: true, stored: true, emailed: true } };
  } catch (error) {
    const detail = errorText(error);
    deps.log("contact.email_failed", { error: detail });
    await deps.recordDelivery(stored.id, stored.deliveryToken, false, detail).catch(() => undefined);
    return { status: 200, result: { ok: true, stored: true, emailed: false } };
  }
}
