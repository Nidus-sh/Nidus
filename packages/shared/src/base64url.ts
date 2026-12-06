const ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

const DECODE = new Map<string, number>();
for (let index = 0; index < ALPHABET.length; index += 1) {
  DECODE.set(ALPHABET[index]!, index);
}

export function bytesToBase64Url(bytes: Uint8Array) {
  let out = "";
  for (let index = 0; index < bytes.length; index += 3) {
    const a = bytes[index] ?? 0;
    const b = bytes[index + 1] ?? 0;
    const c = bytes[index + 2] ?? 0;
    const triple = (a << 16) | (b << 8) | c;
    out += ALPHABET[(triple >> 18) & 63]!;
    out += ALPHABET[(triple >> 12) & 63]!;
    out += index + 1 < bytes.length ? ALPHABET[(triple >> 6) & 63]! : "=";
    out += index + 2 < bytes.length ? ALPHABET[triple & 63]! : "=";
  }
  return out.replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
}

export function base64UrlToBytes(value: string) {
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > 16_000 || /[^A-Za-z0-9_-]/.test(trimmed)) {
    throw new Error("Invalid base64url.");
  }
  const padded = trimmed.replaceAll("-", "+").replaceAll("_", "/");
  const pad = padded.length % 4 === 0 ? "" : "=".repeat(4 - (padded.length % 4));
  const input = padded + pad;
  const out: number[] = [];
  for (let index = 0; index < input.length; index += 4) {
    const c0 = input[index]!;
    const c1 = input[index + 1]!;
    const c2 = input[index + 2]!;
    const c3 = input[index + 3]!;
    const n0 = DECODE.get(c0);
    const n1 = DECODE.get(c1);
    if (n0 === undefined || n1 === undefined) {
      throw new Error("Invalid base64url.");
    }
    const n2 = c2 === "=" ? 0 : DECODE.get(c2);
    const n3 = c3 === "=" ? 0 : DECODE.get(c3);
    if (n2 === undefined || n3 === undefined || (c2 === "=" && c3 !== "=")) {
      throw new Error("Invalid base64url.");
    }
    const triple = (n0 << 18) | (n1 << 12) | (n2 << 6) | n3;
    out.push((triple >> 16) & 255);
    if (c2 !== "=") {
      out.push((triple >> 8) & 255);
    }
    if (c3 !== "=") {
      out.push(triple & 255);
    }
  }
  return Uint8Array.from(out);
}
