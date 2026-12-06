import { base64UrlToBytes, bytesToBase64Url } from "@itam/shared";

const PREFIX = "pbkdf2-sha256";
/**
 * PBKDF2-HMAC-SHA256 rounds for new hashes. Below OWASP's 600,000 on purpose:
 * hashing and checking run inside Convex mutations (sign-in, password change,
 * owner recovery), which get about one second of execution, and WebCrypto in
 * the Convex runtime takes several hundred milliseconds at 600,000. The count
 * is stored in each hash, so it can be raised later without breaking old
 * ones; `verifyPassword` accepts up to MAX_ITERATIONS.
 */
const ITERATIONS = 100_000;
const MIN_ITERATIONS = 100_000;
const MAX_ITERATIONS = 500_000;

export async function hashPassword(password: string) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const hash = await derive(password, salt, ITERATIONS);
  return `${PREFIX}$${ITERATIONS}$${bytesToBase64Url(salt)}$${bytesToBase64Url(hash)}`;
}

export function isStoredPasswordHash(stored: string) {
  const parts = stored.split("$");
  if (parts.length !== 4 || parts[0] !== PREFIX || Number(parts[1]) !== ITERATIONS) {
    return false;
  }
  try {
    const salt = base64UrlToBytes(parts[2] ?? "");
    const hash = base64UrlToBytes(parts[3] ?? "");
    return salt.length === 16 && hash.length === 32;
  } catch {
    return false;
  }
}

export async function verifyPassword(stored: string, password: string) {
  const parts = stored.split("$");
  if (parts.length !== 4 || parts[0] !== PREFIX) {
    return false;
  }
  const iterations = Number(parts[1]);
  if (!Number.isInteger(iterations) || iterations < MIN_ITERATIONS || iterations > MAX_ITERATIONS) {
    return false;
  }
  try {
    const salt = base64UrlToBytes(parts[2] ?? "");
    const expected = base64UrlToBytes(parts[3] ?? "");
    const actual = await derive(password, salt, iterations);
    return timingSafeEqual(actual, expected);
  } catch {
    return false;
  }
}

async function derive(password: string, salt: Uint8Array, iterations: number) {
  const saltCopy = new Uint8Array(salt.byteLength);
  saltCopy.set(salt);
  const material = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(password),
    "PBKDF2",
    false,
    ["deriveBits"],
  );
  const bits = await crypto.subtle.deriveBits(
    { name: "PBKDF2", hash: "SHA-256", salt: saltCopy, iterations },
    material,
    256,
  );
  return new Uint8Array(bits);
}

function timingSafeEqual(left: Uint8Array, right: Uint8Array) {
  if (left.length !== right.length) {
    return false;
  }
  let mismatch = 0;
  for (let index = 0; index < left.length; index += 1) {
    mismatch |= left[index]! ^ right[index]!;
  }
  return mismatch === 0;
}
