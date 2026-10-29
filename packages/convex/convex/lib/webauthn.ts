import { base64UrlToBytes, bytesToBase64Url } from "@itam/shared";
import { cborDecode, cborMapGet, type CborValue } from "./cbor";

const UP = 0x01;
const UV = 0x04;
const BS = 0x10;
const AT = 0x40;

export type PasskeyAlgorithm = "ES256" | "RS256";

export type VerifiedRegistration = {
  credentialId: string;
  publicKeyCose: string;
  algorithm: PasskeyAlgorithm;
  signCount: number;
  aaguid: string;
  backedUp: boolean;
};

export type ClientData = {
  type: string;
  challenge: string;
  origin: string;
  crossOrigin: boolean;
};

function asBuffer(bytes: Uint8Array) {
  const copy = new ArrayBuffer(bytes.byteLength);
  new Uint8Array(copy).set(bytes);
  return copy;
}

async function sha256(bytes: Uint8Array) {
  return new Uint8Array(await crypto.subtle.digest("SHA-256", asBuffer(bytes)));
}

function concat(parts: Uint8Array[]) {
  const length = parts.reduce((sum, part) => sum + part.byteLength, 0);
  const out = new Uint8Array(length);
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.byteLength;
  }
  return out;
}

function equalBytes(left: Uint8Array, right: Uint8Array) {
  if (left.length !== right.length) {
    return false;
  }
  let mismatch = 0;
  for (let index = 0; index < left.length; index += 1) {
    mismatch |= (left[index] ?? 0) ^ (right[index] ?? 0);
  }
  return mismatch === 0;
}

function asMap(value: CborValue | undefined, label: string) {
  if (!(value instanceof Map)) {
    throw new Error(`${label} is not a CBOR map.`);
  }
  return value;
}

function asBytes(value: CborValue | undefined, label: string) {
  if (!(value instanceof Uint8Array) || value.byteLength === 0) {
    throw new Error(`${label} is missing.`);
  }
  return value;
}

function readCounter(authData: Uint8Array) {
  if (authData.byteLength < 37) {
    throw new Error("Authenticator data is too short.");
  }
  const view = new DataView(asBuffer(authData));
  return view.getUint32(33, false);
}

function requireFlags(flags: number, attested: boolean) {
  if ((flags & UP) === 0 || (flags & UV) === 0) {
    throw new Error("Passkey user verification is required.");
  }
  if (attested && (flags & AT) === 0) {
    throw new Error("Passkey credential data is missing.");
  }
}

async function checkRpAndClient(args: {
  authData: Uint8Array;
  clientDataJSON: Uint8Array;
  expectedType: "webauthn.create" | "webauthn.get";
  expectedChallenge: string;
  expectedOrigin: string;
  expectedRpId: string;
  attested: boolean;
}) {
  const client = readClientData(args.clientDataJSON);
  if (client.type !== args.expectedType || client.crossOrigin) {
    throw new Error("Passkey client data was rejected.");
  }
  if (client.origin !== args.expectedOrigin) {
    throw new Error("Passkey origin was rejected.");
  }
  const presented = base64UrlToBytes(client.challenge);
  const expected = base64UrlToBytes(args.expectedChallenge);
  if (!equalBytes(presented, expected)) {
    throw new Error("Passkey challenge was rejected.");
  }
  const flags = args.authData[32] ?? 0;
  requireFlags(flags, args.attested);
  const rpHash = await sha256(new TextEncoder().encode(args.expectedRpId));
  if (!equalBytes(args.authData.subarray(0, 32), rpHash)) {
    throw new Error("Passkey relying party was rejected.");
  }
  return { client, flags, signCount: readCounter(args.authData) };
}

export function readClientData(bytes: Uint8Array): ClientData {
  let parsed: unknown;
  try {
    parsed = JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    throw new Error("Passkey client data is not JSON.");
  }
  if (!parsed || typeof parsed !== "object") {
    throw new Error("Passkey client data is not JSON.");
  }
  const record = parsed as Record<string, unknown>;
  if (typeof record.type !== "string" || typeof record.challenge !== "string" || typeof record.origin !== "string") {
    throw new Error("Passkey client data is incomplete.");
  }
  if (record.crossOrigin === true) {
    throw new Error("Passkey client data was rejected.");
  }
  return {
    type: record.type,
    challenge: record.challenge,
    origin: record.origin,
    crossOrigin: record.crossOrigin === true,
  };
}

function parseAttested(authData: Uint8Array) {
  if (authData.byteLength < 55) {
    throw new Error("Authenticator data is too short.");
  }
  const view = new DataView(asBuffer(authData));
  const idLength = view.getUint16(53, false);
  const idStart = 55;
  const idEnd = idStart + idLength;
  if (idLength < 8 || idEnd > authData.byteLength) {
    throw new Error("Passkey credential id is invalid.");
  }
  const aaguid = authData.subarray(37, 53);
  const credentialId = authData.subarray(idStart, idEnd);
  const coseBytes = authData.subarray(idEnd);
  const decoded = cborDecode(coseBytes);
  return {
    aaguid: [...aaguid].map((byte) => byte.toString(16).padStart(2, "0")).join(""),
    credentialId,
    coseKey: asMap(decoded.value, "COSE key"),
    publicKeyCose: bytesToBase64Url(coseBytes.subarray(0, decoded.consumed)),
  };
}

function stripLeadingZeros(bytes: Uint8Array) {
  let start = 0;
  while (start < bytes.length - 1 && bytes[start] === 0) {
    start += 1;
  }
  return bytes.subarray(start);
}

async function importCoseKey(coseKey: Map<CborValue, CborValue>) {
  const kty = cborMapGet(coseKey, 1);
  const alg = cborMapGet(coseKey, 3);
  if (kty === 2 && alg === -7) {
    const crv = cborMapGet(coseKey, -1);
    const x = cborMapGet(coseKey, -2);
    const y = cborMapGet(coseKey, -3);
    if (crv !== 1 || !(x instanceof Uint8Array) || !(y instanceof Uint8Array) || x.byteLength !== 32 || y.byteLength !== 32) {
      throw new Error("Passkey public key is not P-256.");
    }
    const key = await crypto.subtle.importKey(
      "jwk",
      { kty: "EC", crv: "P-256", x: bytesToBase64Url(x), y: bytesToBase64Url(y), ext: true },
      { name: "ECDSA", namedCurve: "P-256" },
      false,
      ["verify"],
    );
    return { key, algorithm: "ES256" as const };
  }
  if (kty === 3 && alg === -257) {
    const n = cborMapGet(coseKey, -1);
    const e = cborMapGet(coseKey, -2);
    if (!(n instanceof Uint8Array) || !(e instanceof Uint8Array) || n.byteLength < 256 || n.byteLength > 512 || e.byteLength < 1 || e.byteLength > 8) {
      throw new Error("Passkey public key is not RS256.");
    }
    const key = await crypto.subtle.importKey(
      "jwk",
      {
        kty: "RSA",
        n: bytesToBase64Url(stripLeadingZeros(n)),
        e: bytesToBase64Url(stripLeadingZeros(e)),
        alg: "RS256",
        ext: true,
      },
      { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
      false,
      ["verify"],
    );
    return { key, algorithm: "RS256" as const };
  }
  throw new Error("Passkey algorithm is not supported.");
}

function readDerLength(bytes: Uint8Array, offset: number): { length: number; next: number } | null {
  const first = bytes[offset];
  if (first === undefined) {
    return null;
  }
  if ((first & 0x80) === 0) {
    return { length: first, next: offset + 1 };
  }
  const count = first & 0x7f;
  if (count === 0 || count > 2 || offset + 1 + count > bytes.length) {
    return null;
  }
  let length = 0;
  for (let i = 0; i < count; i += 1) {
    length = length * 256 + (bytes[offset + 1 + i] ?? 0);
  }
  return { length, next: offset + 1 + count };
}

function readDerInteger(bytes: Uint8Array, offset: number): { value: Uint8Array; next: number } | null {
  if (bytes[offset] !== 0x02) {
    return null;
  }
  const lenInfo = readDerLength(bytes, offset + 1);
  if (!lenInfo || lenInfo.length === 0 || lenInfo.next + lenInfo.length > bytes.length) {
    return null;
  }
  return { value: bytes.subarray(lenInfo.next, lenInfo.next + lenInfo.length), next: lenInfo.next + lenInfo.length };
}

function derIntegerToRaw32(value: Uint8Array): Uint8Array | null {
  let start = 0;
  while (start < value.length && value[start] === 0) {
    start += 1;
  }
  const stripped = value.subarray(start);
  if (stripped.length > 32) {
    return null;
  }
  const out = new Uint8Array(32);
  out.set(stripped, 32 - stripped.length);
  return out;
}

/**
 * Convert a DER-encoded ECDSA signature (SEQUENCE of two INTEGERs, as sent
 * by real authenticators) to the raw r || s form WebCrypto requires.
 * Returns null when the bytes are not a well-formed P-256 DER signature.
 */
export function derEcdsaToRaw(signature: Uint8Array): Uint8Array | null {
  if (signature[0] !== 0x30) {
    return null;
  }
  const seqLen = readDerLength(signature, 1);
  if (!seqLen || seqLen.next + seqLen.length !== signature.length) {
    return null;
  }
  const r = readDerInteger(signature, seqLen.next);
  if (!r) {
    return null;
  }
  const s = readDerInteger(signature, r.next);
  if (!s || s.next !== signature.length) {
    return null;
  }
  const rRaw = derIntegerToRaw32(r.value);
  const sRaw = derIntegerToRaw32(s.value);
  if (!rRaw || !sRaw) {
    return null;
  }
  const out = new Uint8Array(64);
  out.set(rRaw, 0);
  out.set(sRaw, 32);
  return out;
}

async function verifySignature(key: CryptoKey, algorithm: PasskeyAlgorithm, signature: Uint8Array, data: Uint8Array) {
  const algorithmParams =
    algorithm === "ES256"
      ? { name: "ECDSA", hash: "SHA-256" }
      : { name: "RSASSA-PKCS1-v1_5" };
  let signatureBytes = signature;
  if (algorithm === "ES256") {
    // Real authenticators send DER; WebCrypto needs raw r || s (64 bytes).
    // Accept an already-raw 64-byte signature unchanged.
    const raw = derEcdsaToRaw(signature);
    if (raw) {
      signatureBytes = raw;
    } else if (signature.length !== 64 && signature[0] === 0x30) {
      throw new Error("Passkey signature was rejected.");
    }
  }
  const ok = await crypto.subtle.verify(algorithmParams, key, asBuffer(signatureBytes), asBuffer(data));
  if (!ok) {
    throw new Error("Passkey signature was rejected.");
  }
}

export async function verifyRegistration(args: {
  clientDataJSON: Uint8Array;
  attestationObject: Uint8Array;
  expectedChallenge: string;
  expectedOrigin: string;
  expectedRpId: string;
}): Promise<VerifiedRegistration> {
  const decoded = cborDecode(args.attestationObject);
  const attestation = asMap(decoded.value, "Attestation");
  if (cborMapGet(attestation, "fmt") !== "none") {
    throw new Error("Passkey attestation format is not supported.");
  }
  const statement = asMap(cborMapGet(attestation, "attStmt"), "Attestation statement");
  if (statement.size !== 0) {
    throw new Error("Passkey attestation format is not supported.");
  }
  const authData = asBytes(cborMapGet(attestation, "authData"), "Authenticator data");
  const checked = await checkRpAndClient({
    authData,
    clientDataJSON: args.clientDataJSON,
    expectedType: "webauthn.create",
    expectedChallenge: args.expectedChallenge,
    expectedOrigin: args.expectedOrigin,
    expectedRpId: args.expectedRpId,
    attested: true,
  });
  const attested = parseAttested(authData);
  const imported = await importCoseKey(attested.coseKey);
  return {
    credentialId: bytesToBase64Url(attested.credentialId),
    publicKeyCose: attested.publicKeyCose,
    algorithm: imported.algorithm,
    signCount: checked.signCount,
    aaguid: attested.aaguid,
    backedUp: (checked.flags & BS) !== 0,
  };
}

export async function verifyAssertion(args: {
  clientDataJSON: Uint8Array;
  authenticatorData: Uint8Array;
  signature: Uint8Array;
  expectedChallenge: string;
  expectedOrigin: string;
  expectedRpId: string;
  publicKeyCose: string;
  storedSignCount: number;
}) {
  const checked = await checkRpAndClient({
    authData: args.authenticatorData,
    clientDataJSON: args.clientDataJSON,
    expectedType: "webauthn.get",
    expectedChallenge: args.expectedChallenge,
    expectedOrigin: args.expectedOrigin,
    expectedRpId: args.expectedRpId,
    attested: false,
  });
  if (args.storedSignCount > 0 && checked.signCount <= args.storedSignCount) {
    throw new Error("Passkey signature counter was rejected.");
  }
  const cose = cborDecode(base64UrlToBytes(args.publicKeyCose));
  const imported = await importCoseKey(asMap(cose.value, "COSE key"));
  const clientHash = await sha256(args.clientDataJSON);
  await verifySignature(
    imported.key,
    imported.algorithm,
    args.signature,
    concat([args.authenticatorData, clientHash]),
  );
  return { signCount: checked.signCount > args.storedSignCount ? checked.signCount : args.storedSignCount };
}

export function decodeBounded(value: string, maxChars: number) {
  if (value.length === 0 || value.length > maxChars) {
    throw new Error("Passkey payload is the wrong size.");
  }
  return base64UrlToBytes(value);
}
