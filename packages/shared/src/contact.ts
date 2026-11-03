/** Contact form limits shared by the web Worker and Convex. */
export const CONTACT_LIMITS = {
  name: 100,
  email: 254,
  company: 120,
  teamSize: 20,
  message: 4000,
} as const;

/** One submission per address per window, and a site-wide cap per window. */
export const CONTACT_WINDOW_MS = 60 * 60 * 1000;
export const CONTACT_PER_EMAIL_LIMIT = 3;
export const CONTACT_GLOBAL_LIMIT = 60;

export type ContactInput = {
  name: string;
  email: string;
  company: string;
  teamSize?: string;
  message?: string;
  ssoInterest?: boolean;
};

export type ContactSubmission = {
  name: string;
  email: string;
  company: string;
  teamSize: string;
  message: string;
  ssoInterest: boolean;
};

export type ContactField = keyof ContactSubmission;

export type ContactValidation =
  | { ok: true; value: ContactSubmission }
  | { ok: false; field: ContactField; message: string };

const EMAIL = /^[^\s@<>()[\]\\,;:"]+@[^\s@<>()[\]\\,;:"]+\.[a-z]{2,}$/i;
// Control characters other than tab and newline never belong in a form field.
const CONTROL = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g;

function clean(value: unknown, multiline = false) {
  if (typeof value !== "string") {
    return "";
  }
  const stripped = value.replace(/\r\n?/g, "\n").replace(CONTROL, "");
  return (multiline ? stripped : stripped.replace(/\s+/g, " ")).trim();
}

export function isContactEmail(value: string) {
  return value.length <= CONTACT_LIMITS.email && EMAIL.test(value);
}

/** Normalizes and checks one submission. Returns the first problem it finds. */
export function validateContact(input: Partial<Record<keyof ContactInput, unknown>>): ContactValidation {
  const value: ContactSubmission = {
    name: clean(input.name),
    email: clean(input.email).toLowerCase(),
    company: clean(input.company),
    teamSize: clean(input.teamSize),
    message: clean(input.message, true),
    ssoInterest: input.ssoInterest === true,
  };
  if (!value.name) return { ok: false, field: "name", message: "Enter your name." };
  if (value.name.length > CONTACT_LIMITS.name) return { ok: false, field: "name", message: "Keep your name under 100 characters." };
  if (!value.email) return { ok: false, field: "email", message: "Enter your work email." };
  if (!isContactEmail(value.email)) return { ok: false, field: "email", message: "Enter a valid email address." };
  if (!value.company) return { ok: false, field: "company", message: "Enter your company name." };
  if (value.company.length > CONTACT_LIMITS.company)
    return { ok: false, field: "company", message: "Keep the company name under 120 characters." };
  if (value.teamSize.length > CONTACT_LIMITS.teamSize)
    return { ok: false, field: "teamSize", message: "Keep team size under 20 characters." };
  if (value.message.length > CONTACT_LIMITS.message)
    return { ok: false, field: "message", message: "Keep your message under 4,000 characters." };
  return { ok: true, value };
}
