import { base64UrlToBytes, bytesToBase64Url } from "@itam/shared";
import { describe, expect, test } from "vitest";
import { cborEncode, type CborValue } from "./cbor";
import { derEcdsaToRaw, verifyAssertion } from "./webauthn";

const UP = 0x01;
const UV = 0x04;
const RP_ID = "nidus.example";
const ORIGIN = "https://nidus.example";

function copyBytes(bytes: Uint8Array) {
  const buffer = new ArrayBuffer(bytes.byteLength);
  new Uint8Array(buffer).set(bytes);
  return buffer;
}

async function sha256(bytes: Uint8Array) {
  return new Uint8Array(await crypto.subtle.digest("SHA-256", copyBytes(bytes)));
}

function concat(parts: Uint8Array[]) {
  const out = new Uint8Array(parts.reduce((sum, part) => sum + part.byteLength, 0));
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.byteLength;
  }
  return out;
}

function derEncodeInteger(raw32: Uint8Array) {
  let start = 0;
  while (start < raw32.length - 1 && raw32[start] === 0) {
    start += 1;
  }
  // All-zero value still encodes as a single 0x00 byte.
  const stripped = raw32[start] === 0 && start === raw32.length - 1 ? Uint8Array.of(0) : raw32.subarray(start);
  const needsPrefix = (stripped[0] ?? 0) >= 0x80;
  const body = needsPrefix ? concat([Uint8Array.of(0), stripped]) : Uint8Array.from(stripped);
  return concat([Uint8Array.of(0x02, body.length), body]);
}

function rawToDer(raw: Uint8Array) {
  const body = concat([derEncodeInteger(raw.subarray(0, 32)), derEncodeInteger(raw.subarray(32, 64))]);
  return concat([Uint8Array.of(0x30, body.length), body]);
}

function strippedLength(raw32: Uint8Array) {
  let start = 0;
  while (start < raw32.length - 1 && raw32[start] === 0) {
    start += 1;
  }
  return raw32.length - start;
}

async function makeFixture() {
  const keyPair = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]);
  const jwk = await crypto.subtle.exportKey("jwk", keyPair.publicKey);
  const cose = cborEncode(
    new Map<CborValue, CborValue>([
      [1, 2],
      [3, -7],
      [-1, 1],
      [-2, base64UrlToBytes(jwk.x ?? "")],
      [-3, base64UrlToBytes(jwk.y ?? "")],
    ]),
  );
  const challengeBytes = crypto.getRandomValues(new Uint8Array(32));
  const challenge = bytesToBase64Url(challengeBytes);
  const counter = new Uint8Array(4);
  new DataView(counter.buffer).setUint32(0, 1);
  const authData = concat([await sha256(new TextEncoder().encode(RP_ID)), Uint8Array.of(UP | UV), counter]);
  const clientData = new TextEncoder().encode(
    JSON.stringify({ type: "webauthn.get", challenge, origin: ORIGIN, crossOrigin: false }),
  );
  const signed = concat([authData, await sha256(clientData)]);
  return {
    keyPair,
    publicKeyCose: bytesToBase64Url(cose),
    challenge,
    authData,
    clientData,
    signed,
  };
}

async function signRaw(fixture: Awaited<ReturnType<typeof makeFixture>>) {
  return new Uint8Array(
    await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, fixture.keyPair.privateKey, copyBytes(fixture.signed)),
  );
}

function assertArgs(
  fixture: Awaited<ReturnType<typeof makeFixture>>,
  signature: Uint8Array,
) {
  return {
    clientDataJSON: fixture.clientData,
    authenticatorData: fixture.authData,
    signature,
    expectedChallenge: fixture.challenge,
    expectedOrigin: ORIGIN,
    expectedRpId: RP_ID,
    publicKeyCose: fixture.publicKeyCose,
    storedSignCount: 0,
  };
}

describe("derEcdsaToRaw", () => {
  test("restores leading zeros and strips the 0x00 sign prefix", () => {
    // r has the high bit set (DER gains a 0x00 prefix); s is short.
    const r = new Uint8Array(32);
    r[0] = 0x80;
    r[31] = 0x01;
    const s = new Uint8Array(32);
    s[30] = 0x02;
    s[31] = 0x03;
    const raw = concat([r, s]);
    const der = rawToDer(raw);
    // DER for the high-bit r carries the extra 0x00 byte.
    expect(der.subarray(4, 5)).toEqual(Uint8Array.of(0));
    expect(derEcdsaToRaw(der)).toEqual(raw);
  });

  test("left-pads a short r and s back to 32 bytes each", () => {
    const r = new Uint8Array(32);
    r[31] = 0x07;
    const s = new Uint8Array(32);
    s[29] = 0x01;
    s[31] = 0x09;
    const raw = concat([r, s]);
    expect(derEcdsaToRaw(rawToDer(raw))).toEqual(raw);
  });

  test("returns null for a raw 64-byte signature that is not DER", () => {
    const raw = new Uint8Array(64).fill(0x11);
    expect(derEcdsaToRaw(raw)).toBeNull();
  });
});

describe("verifyAssertion with DER signatures", () => {
  test("accepts a DER-encoded signature built from a raw WebCrypto signature", async () => {
    const fixture = await makeFixture();
    const raw = await signRaw(fixture);
    const der = rawToDer(raw);
    expect(der[0]).toBe(0x30);
    await expect(verifyAssertion(assertArgs(fixture, der))).resolves.toMatchObject({ signCount: 1 });
  });

  test("accepts an already-raw 64-byte signature", async () => {
    const fixture = await makeFixture();
    const raw = await signRaw(fixture);
    expect(raw.length).toBe(64);
    await expect(verifyAssertion(assertArgs(fixture, raw))).resolves.toMatchObject({ signCount: 1 });
  });

  test("accepts a DER signature whose r or s has the high bit set", async () => {
    const fixture = await makeFixture();
    let der: Uint8Array | null = null;
    for (let attempt = 0; attempt < 200 && !der; attempt += 1) {
      const raw = await signRaw(fixture);
      if ((raw[0] ?? 0) >= 0x80 || (raw[32] ?? 0) >= 0x80) {
        der = rawToDer(raw);
      }
    }
    expect(der).not.toBeNull();
    // The high-bit component is encoded with a leading 0x00 in DER.
    await expect(verifyAssertion(assertArgs(fixture, der!))).resolves.toMatchObject({ signCount: 1 });
  });

  test("accepts a DER signature whose r or s is short", async () => {
    const fixture = await makeFixture();
    let der: Uint8Array | null = null;
    for (let attempt = 0; attempt < 5000 && !der; attempt += 1) {
      const raw = await signRaw(fixture);
      if (strippedLength(raw.subarray(0, 32)) < 32 || strippedLength(raw.subarray(32, 64)) < 32) {
        der = rawToDer(raw);
      }
    }
    expect(der).not.toBeNull();
    await expect(verifyAssertion(assertArgs(fixture, der!))).resolves.toMatchObject({ signCount: 1 });
  });

  test("rejects a tampered DER signature", async () => {
    const fixture = await makeFixture();
    const raw = await signRaw(fixture);
    const der = rawToDer(raw);
    const tampered = Uint8Array.from(der);
    tampered[tampered.length - 1] = (tampered[tampered.length - 1] ?? 0) ^ 0xff;
    await expect(verifyAssertion(assertArgs(fixture, tampered))).rejects.toThrow(/signature was rejected/i);
  });

  test("rejects a tampered raw signature", async () => {
    const fixture = await makeFixture();
    const raw = await signRaw(fixture);
    const tampered = Uint8Array.from(raw);
    tampered[10] = (tampered[10] ?? 0) ^ 0xff;
    await expect(verifyAssertion(assertArgs(fixture, tampered))).rejects.toThrow(/signature was rejected/i);
  });
});
