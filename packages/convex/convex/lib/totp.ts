import { PRODUCT_NAME } from "@itam/shared";

const STEP_SECONDS = 30;
const DIGITS = 6;
const ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

export function generateTotpSecret() {
  const bytes = new Uint8Array(20);
  crypto.getRandomValues(bytes);
  return base32Encode(bytes);
}

export function otpauthUrl(email: string, secret: string, issuerName = PRODUCT_NAME) {
  const label = encodeURIComponent(`${issuerName}:${email}`);
  const issuer = encodeURIComponent(issuerName);
  return `otpauth://totp/${label}?secret=${secret}&issuer=${issuer}&algorithm=SHA1&digits=${DIGITS}&period=${STEP_SECONDS}`;
}

export async function totpCode(secret: string, nowMs: number) {
  const counter = Math.floor(nowMs / 1000 / STEP_SECONDS);
  return hotp(base32Decode(secret), counter);
}

export async function totpMatches(secret: string, code: string, nowMs: number) {
  return (await totpMatchCounter(secret, code, nowMs)) !== null;
}

/**
 * The time-step counter the code matched (±1 step), or null. Callers store the
 * last accepted counter and pass it to `totpCounterFresh`, so a code works once.
 */
export async function totpMatchCounter(secret: string, code: string, nowMs: number) {
  const normalized = code.replace(/\s+/g, "");
  if (!/^\d{6}$/.test(normalized)) {
    return null;
  }
  const counter = Math.floor(nowMs / 1000 / STEP_SECONDS);
  const key = base32Decode(secret);
  for (const offset of [-1, 0, 1]) {
    const expected = await hotp(key, counter + offset);
    if (timingSafeEqual(expected, normalized)) {
      return counter + offset;
    }
  }
  return null;
}

/** True when `counter` is newer than the last accepted one (replay guard). */
export function totpCounterFresh(counter: number | null | undefined, lastCounter: number | undefined) {
  if (counter === null || counter === undefined) {
    return false;
  }
  return lastCounter === undefined || counter > lastCounter;
}

export async function hotp(key: Uint8Array, counter: number) {
  const buffer = new ArrayBuffer(8);
  const view = new DataView(buffer);
  view.setUint32(4, counter >>> 0);
  const raw = new ArrayBuffer(key.byteLength);
  new Uint8Array(raw).set(key);
  const cryptoKey = await crypto.subtle.importKey(
    "raw",
    raw,
    { name: "HMAC", hash: "SHA-1" },
    false,
    ["sign"],
  );
  const digest = new Uint8Array(await crypto.subtle.sign("HMAC", cryptoKey, buffer));
  const offset = digest[digest.length - 1]! & 0x0f;
  const binary =
    ((digest[offset]! & 0x7f) << 24) |
    ((digest[offset + 1]! & 0xff) << 16) |
    ((digest[offset + 2]! & 0xff) << 8) |
    (digest[offset + 3]! & 0xff);
  return String(binary % 10 ** DIGITS).padStart(DIGITS, "0");
}

function base32Encode(bytes: Uint8Array) {
  let bits = 0;
  let value = 0;
  let output = "";
  for (const byte of bytes) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      output += ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) {
    output += ALPHABET[(value << (5 - bits)) & 31];
  }
  return output;
}

export function base32Decode(secret: string) {
  const cleaned = secret.trim().toUpperCase().replace(/=+$/, "").replace(/\s+/g, "");
  let bits = 0;
  let value = 0;
  const out: number[] = [];
  for (const char of cleaned) {
    const index = ALPHABET.indexOf(char);
    if (index === -1) {
      throw new Error("TOTP secret is not base32.");
    }
    value = (value << 5) | index;
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  return new Uint8Array(out);
}

function timingSafeEqual(left: string, right: string) {
  if (left.length !== right.length) {
    return false;
  }
  let mismatch = 0;
  for (let index = 0; index < left.length; index += 1) {
    mismatch |= left.charCodeAt(index) ^ right.charCodeAt(index);
  }
  return mismatch === 0;
}
