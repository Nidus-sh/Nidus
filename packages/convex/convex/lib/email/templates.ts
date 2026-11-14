import { DEFAULT_ACCENT_COLOR, DEFAULT_PRIMARY_COLOR, normalizeHexColor, PRODUCT_NAME } from "@itam/shared";

/** Who the message is from: a company (white-label) or Nidus itself (operators, apex). */
export type EmailBrand = {
  name: string;
  primaryColor: string;
  accentColor: string;
  /** Absolute https URL of a raster logo (PNG/JPEG/GIF/WebP). Mail clients drop SVG. */
  logoUrl?: string | null;
  /** Optional fill behind the logo tile, `#rrggbb`. */
  logoBackground?: string | null;
};

/**
 * The Nidus mark, served by the prod web app. A fixed prod URL (not the
 * deployment's apex) so dev and preview mail still shows the mark.
 */
export const NIDUS_EMAIL_LOGO_URL = "https://nidus.sh/android-chrome-192.png";

export const NIDUS_BRAND: EmailBrand = {
  name: PRODUCT_NAME,
  primaryColor: DEFAULT_PRIMARY_COLOR,
  accentColor: DEFAULT_ACCENT_COLOR,
  logoUrl: NIDUS_EMAIL_LOGO_URL,
};

function safeLogoUrl(value: string | null | undefined) {
  if (!value) return null;
  try {
    const url = new URL(value);
    return url.protocol === "https:" ? url.toString() : null;
  } catch {
    return null;
  }
}

export type RenderedEmail = { subject: string; html: string; text: string };

export function escapeHtml(value: string) {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function luminance(hex: string) {
  const value = hex.replace("#", "");
  const channel = (offset: number) => {
    const c = Number.parseInt(value.slice(offset, offset + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(0) + 0.7152 * channel(2) + 0.0722 * channel(4);
}

/** White or near-black text, whichever reads better on the fill. */
function textOn(fill: string) {
  const l = luminance(fill);
  return (1.05) / (l + 0.05) >= (l + 0.05) / (0.0116 + 0.05) ? "#ffffff" : "#18181b";
}

function safeColor(value: string, fallback: string) {
  return normalizeHexColor(value) ?? fallback;
}

type Block =
  | { kind: "p"; text: string }
  | { kind: "button"; label: string; href: string }
  | { kind: "code"; label: string; value: string }
  | { kind: "facts"; rows: Array<[string, string]> }
  | { kind: "note"; text: string };

/**
 * One table-based layout that renders in Outlook, Gmail and Apple Mail, plus
 * a plain-text twin. Every dynamic value is escaped here.
 */
export function layout(brand: EmailBrand, input: { subject: string; preheader: string; heading: string; blocks: Block[] }): RenderedEmail {
  const primary = safeColor(brand.primaryColor, DEFAULT_PRIMARY_COLOR);
  const accent = safeColor(brand.accentColor, DEFAULT_ACCENT_COLOR);
  const onPrimary = textOn(primary);
  const button = luminance(accent) > 0.6 || luminance(accent) < 0.02 ? primary : accent;
  const onButton = textOn(button);
  const parts: string[] = [];
  const text: string[] = [input.heading, ""];
  for (const block of input.blocks) {
    if (block.kind === "p") {
      parts.push(`<p style="margin:0 0 16px;font-size:15px;line-height:1.55;color:#27272a">${escapeHtml(block.text)}</p>`);
      text.push(block.text, "");
    } else if (block.kind === "note") {
      parts.push(`<p style="margin:0 0 16px;font-size:13px;line-height:1.5;color:#63636b">${escapeHtml(block.text)}</p>`);
      text.push(block.text, "");
    } else if (block.kind === "button") {
      parts.push(
        `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:8px 0 24px"><tr><td style="border-radius:10px;background:${button}">` +
          `<a href="${escapeHtml(block.href)}" style="display:inline-block;padding:12px 22px;font-size:15px;font-weight:600;color:${onButton};text-decoration:none;border-radius:10px">${escapeHtml(block.label)}</a>` +
          `</td></tr></table>` +
          `<p style="margin:0 0 16px;font-size:12px;line-height:1.5;color:#63636b;word-break:break-all">Or paste this link into your browser:<br><a href="${escapeHtml(block.href)}" style="color:#63636b">${escapeHtml(block.href)}</a></p>`,
      );
      text.push(`${block.label}: ${block.href}`, "");
    } else if (block.kind === "code") {
      parts.push(
        `<p style="margin:0 0 6px;font-size:13px;color:#63636b">${escapeHtml(block.label)}</p>` +
          `<p style="margin:0 0 20px;font-family:'IBM Plex Mono',ui-monospace,Menlo,Consolas,monospace;font-size:18px;letter-spacing:.06em;color:#18181b;background:#f4f4f5;border-radius:8px;padding:10px 14px;display:inline-block">${escapeHtml(block.value)}</p>`,
      );
      text.push(`${block.label}: ${block.value}`, "");
    } else {
      const rows = block.rows
        .map(
          ([label, value]) =>
            `<tr><td style="padding:4px 16px 4px 0;font-size:13px;color:#63636b;white-space:nowrap;vertical-align:top">${escapeHtml(label)}</td><td style="padding:4px 0;font-size:14px;color:#18181b">${escapeHtml(value)}</td></tr>`,
        )
        .join("");
      parts.push(`<table role="presentation" cellpadding="0" cellspacing="0" style="margin:0 0 20px">${rows}</table>`);
      for (const [label, value] of block.rows) text.push(`${label}: ${value}`);
      text.push("");
    }
  }
  const footer =
    brand.name === PRODUCT_NAME
      ? `Sent by ${PRODUCT_NAME}.`
      : `Sent by ${PRODUCT_NAME} for ${brand.name}.`;
  text.push("—", footer);
  const logoUrl = safeLogoUrl(brand.logoUrl);
  const logoFill = brand.logoBackground ? normalizeHexColor(brand.logoBackground) : null;
  const name = `<span style="font-size:17px;font-weight:700;color:${onPrimary}">${escapeHtml(brand.name)}</span>`;
  const header = logoUrl
    ? `<table role="presentation" cellpadding="0" cellspacing="0"><tr>` +
      `<td style="padding-right:12px;vertical-align:middle"><img src="${escapeHtml(logoUrl)}" width="32" height="32" alt="" style="display:block;width:32px;height:32px;border:0;border-radius:8px;object-fit:contain${logoFill ? `;background:${logoFill}` : ""}"></td>` +
      `<td style="vertical-align:middle">${name}</td></tr></table>`
    : name;
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light"><title>${escapeHtml(input.subject)}</title></head>
<body style="margin:0;padding:0;background:#f4f4f5;font-family:'Source Sans 3','Segoe UI',Helvetica,Arial,sans-serif">
<span style="display:none!important;visibility:hidden;opacity:0;height:0;width:0;overflow:hidden">${escapeHtml(input.preheader)}</span>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f4f4f5;padding:24px 12px"><tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border-radius:14px;overflow:hidden;border:1px solid #e4e4e7">
<tr><td style="background:${primary};padding:16px 28px">${header}</td></tr>
<tr><td style="padding:28px">
<h1 style="margin:0 0 16px;font-size:21px;line-height:1.3;color:#18181b">${escapeHtml(input.heading)}</h1>
${parts.join("\n")}
</td></tr>
<tr><td style="padding:16px 28px;border-top:1px solid #e4e4e7;font-size:12px;color:#8a8a93">${escapeHtml(footer)}</td></tr>
</table></td></tr></table></body></html>`;
  return { subject: input.subject, html, text: text.join("\n") };
}

function minutes(ms: number) {
  const m = Math.round(ms / 60_000);
  if (m >= 60 * 24) {
    const d = Math.round(m / (60 * 24));
    return `${d} day${d === 1 ? "" : "s"}`;
  }
  if (m >= 60) {
    const h = Math.round(m / 60);
    return `${h} hour${h === 1 ? "" : "s"}`;
  }
  return `${m} minutes`;
}

export function passwordResetEmail(brand: EmailBrand, input: { link: string; ttlMs: number; audience: "company" | "operator" }) {
  const where = input.audience === "operator" ? `your ${PRODUCT_NAME} operator account` : `your ${brand.name} account`;
  return layout(brand, {
    subject: `Reset your ${input.audience === "operator" ? `${PRODUCT_NAME} operator` : brand.name} password`,
    preheader: `Choose a new password. The link expires in ${minutes(input.ttlMs)}.`,
    heading: "Reset your password",
    blocks: [
      { kind: "p", text: `Someone asked to reset the password for ${where}. If it was you, choose a new password with the button below.` },
      { kind: "button", label: "Choose a new password", href: input.link },
      { kind: "note", text: `The link works once and expires in ${minutes(input.ttlMs)}. Two-step verification, if you use it, is still required when you sign in.` },
      { kind: "note", text: "If you did not ask for this, ignore this email. Your password stays the same." },
    ],
  });
}

export function inviteEmail(brand: EmailBrand, input: { link: string; ttlMs: number; audience: "company" | "operator" | "owner"; invitedBy: string | null; signInUrl: string | null }) {
  const heading =
    input.audience === "operator"
      ? `You're invited to operate ${PRODUCT_NAME}`
      : input.audience === "owner"
        ? `Your ${brand.name} workspace is ready`
        : `You're invited to ${brand.name}`;
  const opening =
    input.audience === "operator"
      ? `${input.invitedBy ?? "A platform operator"} added you as a ${PRODUCT_NAME} platform operator.`
      : input.audience === "owner"
        ? `A ${PRODUCT_NAME} workspace was created for ${brand.name}, and you are its owner.`
        : `${input.invitedBy ?? "An administrator"} added you to ${brand.name} on ${PRODUCT_NAME}, the IT asset and inventory system.`;
  const blocks: Block[] = [
    { kind: "p", text: opening },
    { kind: "p", text: "Set your password to finish setting up your account." },
    { kind: "button", label: "Set your password", href: input.link },
    { kind: "note", text: `The link works once and expires in ${minutes(input.ttlMs)}. Ask whoever invited you for a new one if it runs out.` },
  ];
  if (input.audience === "operator") {
    blocks.push({ kind: "note", text: "After you set a password you will add an authenticator app or a passkey before the console opens." });
  }
  if (input.signInUrl) {
    blocks.push({ kind: "facts", rows: [["Sign in at", input.signInUrl]] });
  }
  return layout(brand, { subject: heading, preheader: "Set your password to get started.", heading, blocks });
}

export function verifyEmailEmail(brand: EmailBrand, input: { link: string; ttlMs: number }) {
  return layout(brand, {
    subject: `Confirm your email for ${brand.name}`,
    preheader: "Confirm this address so it can receive password resets.",
    heading: "Confirm your email address",
    blocks: [
      { kind: "p", text: `Confirm this is your address for ${brand.name}. Password reset links are only sent to confirmed addresses.` },
      { kind: "button", label: "Confirm email", href: input.link },
      { kind: "note", text: `The link expires in ${minutes(input.ttlMs)}. If you did not ask for this, ignore this email.` },
    ],
  });
}

export type SecurityEvent =
  | "password_changed"
  | "password_reset"
  | "password_reset_by_admin"
  | "two_step_enabled"
  | "two_step_disabled"
  | "recovery_codes_regenerated"
  | "passkey_added"
  | "passkey_removed"
  | "email_verified";

const SECURITY_COPY: Record<SecurityEvent, { subject: string; line: string }> = {
  password_changed: { subject: "Your password was changed", line: "The password for your account was changed." },
  password_reset: { subject: "Your password was reset", line: "Your password was reset with an emailed link, and your other sessions were signed out." },
  password_reset_by_admin: { subject: "An administrator reset your password", line: "An administrator set a new password for your account. Two-step verification was turned off; you can turn it on again from your profile." },
  two_step_enabled: { subject: "Two-step verification is on", line: "Two-step verification was turned on for your account." },
  two_step_disabled: { subject: "Two-step verification was turned off", line: "Two-step verification was turned off for your account." },
  recovery_codes_regenerated: { subject: "New recovery codes were created", line: "New two-step recovery codes were created. The old ones no longer work." },
  passkey_added: { subject: "A passkey was added", line: "A new passkey was added to your account." },
  passkey_removed: { subject: "A passkey was removed", line: "A passkey was removed from your account." },
  email_verified: { subject: "Your email is confirmed", line: "This email address is now confirmed and can receive password reset links." },
};

export function securityNoticeEmail(brand: EmailBrand, input: { event: SecurityEvent; detail: string | null; occurredAt: number; manageUrl: string | null }) {
  const copy = SECURITY_COPY[input.event];
  const rows: Array<[string, string]> = [["When", new Date(input.occurredAt).toUTCString()]];
  if (input.detail) rows.push(["Detail", input.detail]);
  const blocks: Block[] = [
    { kind: "p", text: copy.line },
    { kind: "facts", rows },
    {
      kind: "note",
      text:
        input.event === "email_verified"
          ? "If this was not you, contact your administrator."
          : "If this was you, there is nothing to do. If it was not, reset your password now and tell your administrator.",
    },
  ];
  if (input.manageUrl) blocks.splice(2, 0, { kind: "button", label: "Review your account", href: input.manageUrl });
  return layout(brand, { subject: `${copy.subject} · ${brand.name}`, preheader: copy.line, heading: copy.subject, blocks });
}

export function temporaryPasswordEmail(brand: EmailBrand, input: { signInUrl: string | null; slug: string; password: string; reason: "provisioned" | "reset" }) {
  const opening =
    input.reason === "provisioned"
      ? `A ${PRODUCT_NAME} workspace was created for ${brand.name}, and you are its owner.`
      : `A platform operator issued a new temporary password for your ${brand.name} owner account.`;
  return layout(brand, {
    subject: `Finish setting up ${brand.name} on ${PRODUCT_NAME}`,
    preheader: "Sign in with your temporary password, then choose your own.",
    heading: input.reason === "provisioned" ? `Your ${brand.name} workspace is ready` : "Your temporary password",
    blocks: [
      { kind: "p", text: opening },
      ...(input.signInUrl ? [{ kind: "button" as const, label: "Sign in", href: input.signInUrl }] : []),
      { kind: "facts", rows: [["Company", input.slug], ...(input.signInUrl ? [] : [["Sign in at", `the ${PRODUCT_NAME} sign-in page`] as [string, string]])] },
      { kind: "code", label: "Temporary password", value: input.password },
      { kind: "note", text: "You will choose a new password right after you sign in. The temporary password stops working once you do." },
    ],
  });
}

export function acknowledgmentEmail(brand: EmailBrand, input: { assetTag: string; assetName: string; signInUrl: string | null }) {
  return layout(brand, {
    subject: `Acknowledge ${input.assetTag}`,
    preheader: `${brand.name} assigned ${input.assetTag} to you.`,
    heading: `Please acknowledge ${input.assetTag}`,
    blocks: [
      { kind: "p", text: `${brand.name} assigned ${input.assetTag} ${input.assetName} to you. Sign in to ${PRODUCT_NAME} and acknowledge it.` },
      ...(input.signInUrl ? [{ kind: "button" as const, label: "Open Nidus", href: input.signInUrl }] : []),
      { kind: "note", text: "This email does not complete the handoff." },
    ],
  });
}

/**
 * A staff receipt (#74). The button opens the receipt without a sign-in, so
 * the copy asks the person not to forward it.
 */
export function receiptEmail(
  brand: EmailBrand,
  input: {
    link: string;
    reference: string;
    recipientName: string;
    itemNames: string[];
    requestedByName: string | null;
    expiresAt: number;
  },
) {
  const shown = input.itemNames.slice(0, 8);
  const more = input.itemNames.length - shown.length;
  const expires = new Date(input.expiresAt).toLocaleDateString("en-US", {
    month: "long",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  });
  const count = input.itemNames.length;
  return layout(brand, {
    subject: `Please sign for your ${count === 1 ? "item" : "items"} from ${brand.name}`,
    preheader: `${count} ${count === 1 ? "item is" : "items are"} waiting for your signature (receipt ${input.reference}).`,
    heading: "Please confirm what you received",
    blocks: [
      {
        kind: "p",
        text: `Hi ${input.recipientName}, ${input.requestedByName ?? brand.name} recorded handing you the ${count === 1 ? "item" : "items"} below. Check ${count === 1 ? "it" : "them"} and sign the receipt. You do not need to sign in.`,
      },
      {
        kind: "facts",
        rows: [
          ...shown.map((name): [string, string] => ["Item", name]),
          ...(more > 0 ? ([["More", `${more} more on the receipt`]] as Array<[string, string]>) : []),
          ["Receipt", input.reference],
        ],
      },
      { kind: "button", label: "Review and sign", href: input.link },
      {
        kind: "note",
        text: `This link is for you only and works until ${expires}. Do not forward this email. If something is wrong, open the link and choose "Something is wrong".`,
      },
    ],
  });
}

export function alertEmail(brand: EmailBrand, input: { title: string; body: string; link: string | null }) {
  return layout(brand, {
    subject: input.title,
    preheader: input.body.slice(0, 120),
    heading: input.title,
    blocks: [
      ...input.body.split(/\n{2,}/).filter(Boolean).map((text) => ({ kind: "p" as const, text })),
      ...(input.link ? [{ kind: "button" as const, label: "Open in Nidus", href: input.link }] : []),
    ],
  });
}

/** A timed operator grant (#97) ends in a week. The company falls back to what it pays for; nothing is deleted. */
export function grantEndingEmail(brand: EmailBrand, input: { what: string; endsOn: string; fallback: string; billingUrl: string | null }) {
  return layout(brand, {
    subject: `${input.what} from ${PRODUCT_NAME} ends on ${input.endsOn}`,
    preheader: `Your free ${input.what} ends on ${input.endsOn}.`,
    heading: `Your free ${input.what} ends soon`,
    blocks: [
      { kind: "p", text: `${PRODUCT_NAME} gave ${brand.name} ${input.what} for free. That ends on ${input.endsOn}.` },
      { kind: "p", text: `After that, ${brand.name} goes back to ${input.fallback}. Nothing is deleted; anything over that plan's limits stays and you will see a reminder to upgrade.` },
      ...(input.billingUrl ? [{ kind: "button" as const, label: "Open billing", href: input.billingUrl }] : []),
      { kind: "note", text: "Questions? Reply to this email or contact Nidus support." },
    ],
  });
}

/** A trial with no payment set up ends soon (#98). Nothing is deleted when it does. */
export function trialEndingEmail(brand: EmailBrand, input: { plan: string; endsOn: string; billingUrl: string | null }) {
  return layout(brand, {
    subject: `Your ${PRODUCT_NAME} ${input.plan} trial ends on ${input.endsOn}`,
    preheader: `Add payment before ${input.endsOn} to keep the ${input.plan} plan.`,
    heading: `Your ${input.plan} trial ends soon`,
    blocks: [
      { kind: "p", text: `${brand.name}'s ${input.plan} trial ends on ${input.endsOn}.` },
      {
        kind: "p",
        text: `To keep the ${input.plan} plan, an admin can choose it and pay in Administration → Billing. Otherwise ${brand.name} moves to the Free plan's limits. Nothing is deleted; anything over those limits stays and you will see a reminder to upgrade.`,
      },
      ...(input.billingUrl ? [{ kind: "button" as const, label: "Open billing", href: input.billingUrl }] : []),
      { kind: "note", text: "Questions? Reply to this email or contact Nidus support." },
    ],
  });
}

/** IT's receipt to a leaver for the assets they handed back (offboarding). */
export function returnReceiptEmail(
  brand: EmailBrand,
  input: { number: string; personName: string; issuedByName: string; issuedAt: number; items: Array<{ assetTag: string; name: string; returnedAt: number }> },
) {
  const day = (ms: number) => new Date(ms).toISOString().slice(0, 10);
  return layout(brand, {
    subject: `Return receipt ${input.number}`,
    preheader: `${brand.name} received ${input.items.length} item${input.items.length === 1 ? "" : "s"} back from you.`,
    heading: "Your return receipt",
    blocks: [
      { kind: "p", text: `${input.personName}, ${brand.name} IT confirms it received these items back from you.` },
      { kind: "facts", rows: input.items.map((item) => [item.assetTag, `${item.name} · returned ${day(item.returnedAt)}`] as [string, string]) },
      { kind: "facts", rows: [["Receipt", input.number], ["Issued by", input.issuedByName], ["Issued", day(input.issuedAt)]] },
      { kind: "note", text: "Keep this email as your record. Reply to your IT team if anything is missing or wrong." },
    ],
  });
}
