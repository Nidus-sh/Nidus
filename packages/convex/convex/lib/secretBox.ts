import { xchacha20poly1305 } from "@noble/ciphers/chacha.js";
import { base64UrlToBytes, bytesToBase64Url } from "@itam/shared";
import { itamError } from "./errors";

/**
 * Encryption at rest for secrets Nidus keeps in Convex: integration secrets
 * (`integrationConfigs.secretValue`: Entra client secrets, Intune/Datto,
 * Freshdesk, Teams webhook URLs), company AI keys (`aiSettings.apiKey`) and
 * TOTP secrets (operators, company password users, owner recovery).
 *
 * Key: `ITAM_SECRETS_KEY` on the Convex deployment, base64url of 32 random
 * bytes. Without it values are stored as they are, so dev keeps working;
 * `secrets:encryptExisting` seals rows written before the key was set.
 *
 * Stored form: `enc:v1:<base64url(nonce | ciphertext)>`, XChaCha20-Poly1305
 * with a random 24-byte nonce and the field's purpose as associated data, so a
 * sealed value cannot be moved to another kind of field. Synchronous on
 * purpose: the read sites are plain functions.
 */
export const SEALED_PREFIX = "enc:v1:";

export type SecretPurpose = "integration" | "ai_key" | "totp";

const encoder = new TextEncoder();
const decoder = new TextDecoder();

let cached: { raw: string; key: Uint8Array } | null = null;

function secretsKey(): Uint8Array | null {
  const raw = process.env.ITAM_SECRETS_KEY?.trim() ?? "";
  if (!raw) {
    return null;
  }
  if (cached && cached.raw === raw) {
    return cached.key;
  }
  let key: Uint8Array;
  try {
    key = base64UrlToBytes(raw);
  } catch {
    throw itamError("MISCONFIGURED", "ITAM_SECRETS_KEY must be base64url of 32 bytes.");
  }
  if (key.length !== 32) {
    throw itamError("MISCONFIGURED", "ITAM_SECRETS_KEY must be base64url of 32 bytes.");
  }
  cached = { raw, key };
  return key;
}

export function isSealed(value: string | null | undefined) {
  return typeof value === "string" && value.startsWith(SEALED_PREFIX);
}

export function secretsKeyConfigured() {
  return secretsKey() !== null;
}

/** Encrypts a secret for storage. Already-sealed values and empty values pass through. */
export function sealSecret(value: string, purpose: SecretPurpose): string;
export function sealSecret(value: string | undefined, purpose: SecretPurpose): string | undefined;
export function sealSecret(value: string | undefined, purpose: SecretPurpose) {
  if (value === undefined || value === "" || isSealed(value)) {
    return value;
  }
  const key = secretsKey();
  if (!key) {
    return value;
  }
  const nonce = new Uint8Array(24);
  crypto.getRandomValues(nonce);
  const sealed = xchacha20poly1305(key, nonce, encoder.encode(purpose)).encrypt(encoder.encode(value));
  const out = new Uint8Array(nonce.length + sealed.length);
  out.set(nonce, 0);
  out.set(sealed, nonce.length);
  return `${SEALED_PREFIX}${bytesToBase64Url(out)}`;
}

/** Decrypts a stored secret. Plain (legacy) values are returned unchanged. */
export function openSecret(value: string, purpose: SecretPurpose): string;
export function openSecret(value: string | undefined, purpose: SecretPurpose): string | undefined;
export function openSecret(value: string | null | undefined, purpose: SecretPurpose): string | null | undefined;
export function openSecret(value: string | null | undefined, purpose: SecretPurpose) {
  if (!isSealed(value)) {
    return value;
  }
  const key = secretsKey();
  if (!key) {
    throw itamError("MISCONFIGURED", "A stored secret is encrypted but ITAM_SECRETS_KEY is not set.");
  }
  try {
    const bytes = base64UrlToBytes(value!.slice(SEALED_PREFIX.length));
    const plain = xchacha20poly1305(key, bytes.slice(0, 24), encoder.encode(purpose)).decrypt(bytes.slice(24));
    return decoder.decode(plain);
  } catch {
    throw itamError("MISCONFIGURED", "A stored secret could not be decrypted. Check ITAM_SECRETS_KEY.");
  }
}
