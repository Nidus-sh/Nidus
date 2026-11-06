/**
 * One-time recovery codes for a company user's two-step verification.
 * Only SHA-256 hashes are stored; the plaintext is shown once at creation.
 */
const ALPHABET = "abcdefghjkmnpqrstuvwxyz23456789";
export const RECOVERY_CODE_COUNT = 10;

function randomChunk(length: number) {
  const bytes = crypto.getRandomValues(new Uint8Array(length));
  let out = "";
  for (const byte of bytes) {
    out += ALPHABET[byte % ALPHABET.length];
  }
  return out;
}

/** Ten codes shaped like `k7p2m-x9qrt`. */
export function generateRecoveryCodes(count = RECOVERY_CODE_COUNT) {
  return Array.from({ length: count }, () => `${randomChunk(5)}-${randomChunk(5)}`);
}

/** Lowercase, no spaces or dashes, so `K7P2M X9QRT` matches `k7p2m-x9qrt`. */
export function normalizeRecoveryCode(code: string) {
  return code.toLowerCase().replace(/[\s-]+/g, "");
}

export async function hashRecoveryCode(code: string) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(normalizeRecoveryCode(code)));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

export async function hashRecoveryCodes(codes: string[]) {
  return await Promise.all(codes.map(hashRecoveryCode));
}

/** A recovery code looks like 10 letters/digits once normalized; a TOTP code is 6 digits. */
export function looksLikeRecoveryCode(code: string) {
  return /^[a-z0-9]{10}$/.test(normalizeRecoveryCode(code));
}
