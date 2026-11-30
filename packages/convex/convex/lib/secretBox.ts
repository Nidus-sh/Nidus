import { xchacha20poly1305 } from "@noble/ciphers/chacha.js";
import { base64UrlToBytes, bytesToBase64Url } from "@itam/shared";
import { itamError } from "./errors";

/**
 * Encryption at rest for secrets Nidus keeps in Convex: integration secrets
 * (`integrationConfigs.secretValue`: Entra client secrets, Intune/Datto,
 * Freshdesk, Teams webhook URLs), webhook signing secrets, company AI keys
 * (`aiSettings.apiKey`) and TOTP secrets (operators, company password users,
 * owner recovery).
 *
 * Key: `ITAM_SECRETS_KEY` on the Convex deployment, base64url of 32 random
 * bytes. It is required wherever `SITE_URL` is public (prod): sealing without
 * it fails instead of storing plaintext. Only a loopback or unset `SITE_URL`
 * (local dev, tests) may store values as they are.
 *
 * Stored form: `enc:v2:<base64url(nonce | ciphertext)>`, XChaCha20-Poly1305
 * with a random 24-byte nonce. The associated data binds the field's purpose
 * and its scope (the company id, or `platform` for operator secrets), so a
 * sealed value cannot be moved to another kind of field or another company.
 * `enc:v1:` values (purpose only) still open; `secrets:encryptExisting`
 * rewrites them as v2. Synchronous on purpose: the read sites are plain
 * functions.
 */
const V1_PREFIX = "enc:v1:";
const V2_PREFIX = "enc:v2:";

export type SecretPurpose = "integration" | "ai_key" | "totp";
/** A company id, or `platform` for platform operator secrets. */
export type SecretScope = string;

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

/** Plaintext storage is allowed only when the deployment is not public. */
export function plaintextSecretsAllowed() {
  const siteUrl = process.env.SITE_URL?.trim() ?? "";
  if (!siteUrl) {
    return true;
  }
  try {
    const host = new URL(siteUrl).hostname.toLowerCase();
    return host === "localhost" || host === "127.0.0.1" || host === "[::1]" || host.endsWith(".localhost");
  } catch {
    return false;
  }
}

export function isSealed(value: string | null | undefined) {
  return typeof value === "string" && (value.startsWith(V1_PREFIX) || value.startsWith(V2_PREFIX));
}

/** True for values sealed in the current format (v2). */
export function isCurrentlySealed(value: string | null | undefined) {
  return typeof value === "string" && value.startsWith(V2_PREFIX);
}

export function secretsKeyConfigured() {
  return secretsKey() !== null;
}

function aad(version: 1 | 2, purpose: SecretPurpose, scope: SecretScope | undefined) {
  if (version === 1) {
    return encoder.encode(purpose);
  }
  if (!scope) {
    throw itamError("MISCONFIGURED", "A secret scope is required.");
  }
  return encoder.encode(`v2|${purpose}|${scope}`);
}

/**
 * Encrypts a secret for storage. Empty values pass through. Every other value
 * is sealed, even one that already looks sealed, so a typed `enc:v1:...`
 * string is stored as data and never trusted as ciphertext.
 */
export function sealSecret(value: string, purpose: SecretPurpose, scope: SecretScope): string;
export function sealSecret(value: string | undefined, purpose: SecretPurpose, scope: SecretScope): string | undefined;
export function sealSecret(value: string | undefined, purpose: SecretPurpose, scope: SecretScope) {
  if (value === undefined || value === "") {
    return value;
  }
  const key = secretsKey();
  if (!key) {
    if (plaintextSecretsAllowed()) {
      return value;
    }
    throw itamError("MISCONFIGURED", "ITAM_SECRETS_KEY is not set, so secrets cannot be saved.");
  }
  const nonce = new Uint8Array(24);
  crypto.getRandomValues(nonce);
  const sealed = xchacha20poly1305(key, nonce, aad(2, purpose, scope)).encrypt(encoder.encode(value));
  const out = new Uint8Array(nonce.length + sealed.length);
  out.set(nonce, 0);
  out.set(sealed, nonce.length);
  return `${V2_PREFIX}${bytesToBase64Url(out)}`;
}

/** Decrypts a stored secret. Plain (legacy) values are returned unchanged. */
export function openSecret(value: string, purpose: SecretPurpose, scope: SecretScope | undefined): string;
export function openSecret(value: string | undefined, purpose: SecretPurpose, scope: SecretScope | undefined): string | undefined;
export function openSecret(
  value: string | null | undefined,
  purpose: SecretPurpose,
  scope: SecretScope | undefined,
): string | null | undefined;
export function openSecret(value: string | null | undefined, purpose: SecretPurpose, scope: SecretScope | undefined) {
  if (!isSealed(value)) {
    return value;
  }
  const key = secretsKey();
  if (!key) {
    throw itamError("MISCONFIGURED", "A stored secret is encrypted but ITAM_SECRETS_KEY is not set.");
  }
  const version = value!.startsWith(V2_PREFIX) ? 2 : 1;
  const associated = aad(version, purpose, scope);
  try {
    const bytes = base64UrlToBytes(value!.slice(V2_PREFIX.length));
    const plain = xchacha20poly1305(key, bytes.slice(0, 24), associated).decrypt(bytes.slice(24));
    return decoder.decode(plain);
  } catch {
    throw itamError("MISCONFIGURED", "A stored secret could not be decrypted. Check ITAM_SECRETS_KEY.");
  }
}
