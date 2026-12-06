/**
 * Operator-issued temporary passwords.
 *
 * DECISIONS.md (Temporary owner passwords): generated in a Convex action,
 * hashed before any mutation sees it, never logged, never stored in
 * plaintext, and shown to the operator once (or emailed when outbound email
 * is configured). The owner must replace it at first sign-in.
 */

// No 0/O, 1/l/I: the password is read off a screen and typed by hand.
const ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789";
const GROUPS = 4;
const GROUP_LENGTH = 5;

/** 20 random characters in four groups (about 116 bits), 23 with separators. */
export function generateTemporaryPassword() {
  const chars: string[] = [];
  const limit = 256 - (256 % ALPHABET.length);
  while (chars.length < GROUPS * GROUP_LENGTH) {
    const bytes = crypto.getRandomValues(new Uint8Array(32));
    for (const byte of bytes) {
      // Rejection sampling keeps every character equally likely.
      if (byte < limit && chars.length < GROUPS * GROUP_LENGTH) {
        chars.push(ALPHABET[byte % ALPHABET.length]!);
      }
    }
  }
  const groups: string[] = [];
  for (let index = 0; index < GROUPS; index += 1) {
    groups.push(chars.slice(index * GROUP_LENGTH, (index + 1) * GROUP_LENGTH).join(""));
  }
  return groups.join("-");
}

/** Shared company password policy: 12–128 characters, not the email address. */
export function companyPasswordProblem(password: string, email: string) {
  if (password.length < 12 || password.length > 128) {
    return "Password must be 12–128 characters.";
  }
  if (email && password.toLowerCase() === email.trim().toLowerCase()) {
    return "Choose a password that is not the email address.";
  }
  return null;
}
