/** Longest display name a person can choose for themselves or be given. */
export const DISPLAY_NAME_MAX = 100;

// C0/C1 control characters plus bidi overrides and isolates, which can make a
// name render misleadingly next to other text (audit labels, people lists).
const FORBIDDEN = /[\u0000-\u001F\u007F-\u009F\u202A-\u202E\u2066-\u2069]/u;

export type DisplayNameCheck = { ok: true; name: string } | { ok: false; message: string };

/**
 * Normalizes a user-chosen display name: trims outer whitespace and requires
 * 1–100 characters with no control characters. Shared by the server mutations
 * and the web/mobile forms so both give the same answer.
 */
export function checkDisplayName(value: string): DisplayNameCheck {
  const name = value.trim();
  if (name.length === 0) {
    return { ok: false, message: "Enter a name." };
  }
  if ([...name].length > DISPLAY_NAME_MAX) {
    return { ok: false, message: `Use ${DISPLAY_NAME_MAX} characters or fewer.` };
  }
  if (FORBIDDEN.test(name)) {
    return { ok: false, message: "The name can't contain control characters." };
  }
  return { ok: true, name };
}
