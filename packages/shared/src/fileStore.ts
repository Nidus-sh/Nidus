/**
 * The itam-web Worker's `/files/*` endpoint over an R2 bucket. Kept free of
 * Worker types so it can be tested with a fake bucket.
 *
 *   OPTIONS /files/*            CORS preflight (company hosts upload to the apex)
 *   POST|PUT /files/upload?...  store bytes under a Convex-signed ticket; returns { storageId: <receipt> }
 *   POST /files/delete          Convex-signed delete of keys and/or company prefixes
 *   GET|HEAD /files/<key>?sig=  read a file with a Convex-signed URL
 *
 * Every file is encrypted before it reaches R2 (AES-256-GCM with
 * ITAM_FILES_ENCRYPTION_KEY, a Worker-only secret), so the R2 dashboard shows
 * only ciphertext typed application/octet-stream. The real content type is
 * inside the ciphertext. Layout: "NDS1" | 12-byte IV | GCM(typeLen u8 | type | bytes),
 * with the object key as additional data so a blob cannot be moved to another key.
 */
import { base64UrlToBytes } from "./base64url";
import {
  FILE_PURPOSE_TYPES,
  filePurposeOf,
  isFileKey,
  isPlainStoredPurpose,
  isTenantFilePrefix,
  normalizeFileContentType,
  sha256Hex,
  signFileReceipt,
  verifyFileDelete,
  verifyFileRead,
  verifyUploadTicket,
  type FileDeleteRequest,
} from "./fileTokens";

export type FileObject = {
  body: ReadableStream | null;
  size: number;
  httpMetadata?: { contentType?: string };
};

export type FileBucket = {
  head(key: string): Promise<unknown | null>;
  get(key: string): Promise<FileObject | null>;
  /** Resolves to null when `onlyIf` fails (R2 semantics), so a key is written once. */
  put(
    key: string,
    value: ArrayBuffer,
    options: { httpMetadata: { contentType: string }; onlyIf?: { etagDoesNotMatch: string } },
  ): Promise<unknown | null>;
  delete(keys: string | string[]): Promise<void>;
  list(options: { prefix: string; cursor?: string; limit?: number }): Promise<{
    objects: { key: string }[];
    truncated: boolean;
    cursor?: string;
  }>;
};

export type FileStoreDeps = {
  bucket: FileBucket | null | undefined;
  /** Signing secret shared with Convex. */
  secret: string | null | undefined;
  /** base64url of 32 random bytes; Worker-only, never in Convex. */
  encryptionKey: string | null | undefined;
  now?: () => number;
};

const MAGIC = new Uint8Array([0x4e, 0x44, 0x53, 0x31]); // "NDS1"
const IV_BYTES = 12;
const textEncoder = new TextEncoder();
const aesKeys = new Map<string, Promise<CryptoKey>>();

function aesKey(encoded: string): Promise<CryptoKey> {
  let key = aesKeys.get(encoded);
  if (!key) {
    const raw = base64UrlToBytes(encoded);
    if (raw.length !== 32) {
      throw new Error("ITAM_FILES_ENCRYPTION_KEY must be 32 bytes (base64url).");
    }
    key = crypto.subtle.importKey("raw", raw as BufferSource, { name: "AES-GCM" }, false, ["encrypt", "decrypt"]);
    aesKeys.set(encoded, key);
  }
  return key;
}

export async function encryptFile(encryptionKey: string, objectKey: string, contentType: string, bytes: ArrayBuffer) {
  const type = textEncoder.encode(contentType);
  if (type.length > 255) throw new Error("Content type too long.");
  const plain = new Uint8Array(1 + type.length + bytes.byteLength);
  plain[0] = type.length;
  plain.set(type, 1);
  plain.set(new Uint8Array(bytes), 1 + type.length);
  const iv = crypto.getRandomValues(new Uint8Array(IV_BYTES));
  const sealed = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv, additionalData: textEncoder.encode(objectKey) },
    await aesKey(encryptionKey),
    plain,
  );
  const out = new Uint8Array(MAGIC.length + IV_BYTES + sealed.byteLength);
  out.set(MAGIC, 0);
  out.set(iv, MAGIC.length);
  out.set(new Uint8Array(sealed), MAGIC.length + IV_BYTES);
  return out.buffer;
}

export async function decryptFile(
  encryptionKey: string,
  objectKey: string,
  stored: ArrayBuffer,
): Promise<{ contentType: string; bytes: Uint8Array } | null> {
  const data = new Uint8Array(stored);
  if (data.length < MAGIC.length + IV_BYTES + 17 || !MAGIC.every((byte, index) => data[index] === byte)) {
    return null;
  }
  try {
    const plain = new Uint8Array(
      await crypto.subtle.decrypt(
        { name: "AES-GCM", iv: data.slice(MAGIC.length, MAGIC.length + IV_BYTES), additionalData: textEncoder.encode(objectKey) },
        await aesKey(encryptionKey),
        data.slice(MAGIC.length + IV_BYTES),
      ),
    );
    const typeLength = plain[0]!;
    return {
      contentType: new TextDecoder().decode(plain.slice(1, 1 + typeLength)),
      bytes: plain.slice(1 + typeLength),
    };
  } catch {
    return null;
  }
}

const DELETE_BODY_MAX = 64 * 1024;
const LIST_PAGES_MAX = 100;

const CORS_HEADERS: Record<string, string> = {
  "access-control-allow-origin": "*",
  "access-control-allow-methods": "GET, HEAD, POST, PUT, OPTIONS",
  "access-control-allow-headers": "content-type",
  "access-control-max-age": "86400",
};

function json(status: number, body: unknown, extra: Record<string, string> = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", ...extra },
  });
}

function fail(status: number, message: string) {
  return json(status, { ok: false, message }, CORS_HEADERS);
}

export async function handleFileRequest(request: Request, deps: FileStoreDeps): Promise<Response> {
  const url = new URL(request.url);
  if (!url.pathname.startsWith("/files/")) {
    return fail(404, "Not found.");
  }
  const rest = decodeURIComponent(url.pathname.slice("/files/".length));
  const method = request.method.toUpperCase();
  if (method === "OPTIONS") {
    return new Response(null, { status: 204, headers: CORS_HEADERS });
  }
  const { bucket, secret, encryptionKey } = deps;
  if (!bucket || !secret || !encryptionKey) {
    return fail(503, "File storage is not set up.");
  }
  const now = deps.now?.() ?? Date.now();
  if (rest === "upload" && (method === "POST" || method === "PUT")) {
    return await upload(request, url, bucket, secret, encryptionKey, now);
  }
  if (rest === "delete" && method === "POST") {
    return await remove(request, bucket, secret, now);
  }
  if ((method === "GET" || method === "HEAD") && isFileKey(rest)) {
    return await read(method, rest, url, bucket, secret, encryptionKey, now);
  }
  return fail(404, "Not found.");
}

async function upload(
  request: Request,
  url: URL,
  bucket: FileBucket,
  secret: string,
  encryptionKey: string,
  now: number,
) {
  const ticket = await verifyUploadTicket(secret, url.searchParams, now);
  if (!ticket) {
    return fail(403, "This upload link is invalid or has expired.");
  }
  const purpose = filePurposeOf(ticket.key)!;
  const contentType = normalizeFileContentType(request.headers.get("content-type"));
  if (!FILE_PURPOSE_TYPES[purpose].includes(contentType)) {
    return fail(415, "That file type is not allowed here.");
  }
  const declared = Number(request.headers.get("content-length") ?? "0");
  if (declared > ticket.maxBytes) {
    return fail(413, "That file is too large.");
  }
  const bytes = await request.arrayBuffer();
  if (bytes.byteLength === 0) {
    return fail(400, "That file is empty.");
  }
  if (bytes.byteLength > ticket.maxBytes) {
    return fail(413, "That file is too large.");
  }
  // Tickets are single use: a key is written once and never replaced. The head
  // check is a fast path; the conditional put below is what stops two uploads
  // with the same ticket from racing.
  if (await bucket.head(ticket.key)) {
    return fail(409, "This upload link was already used.");
  }
  // Installers are stored as they are: encrypting would hold four copies of a
  // large file in Worker memory at once, and public builds carry no personal data.
  const plain = isPlainStoredPurpose(ticket.key);
  const sealed = plain ? bytes : await encryptFile(encryptionKey, ticket.key, contentType, bytes);
  // The stored type is deliberately generic; the real one is inside the ciphertext.
  const written = await bucket.put(ticket.key, sealed, {
    httpMetadata: { contentType: plain ? contentType : "application/octet-stream" },
    onlyIf: { etagDoesNotMatch: "*" },
  });
  if (written === null) {
    return fail(409, "This upload link was already used.");
  }
  const storageId = await signFileReceipt(secret, {
    key: ticket.key,
    size: bytes.byteLength,
    sha256: await sha256Hex(bytes),
    contentType,
  });
  return json(200, { storageId }, CORS_HEADERS);
}

async function remove(request: Request, bucket: FileBucket, secret: string, now: number) {
  const body = await request.text();
  if (body.length > DELETE_BODY_MAX) {
    return fail(413, "Too many files in one request.");
  }
  if (!(await verifyFileDelete(secret, body, request.headers.get("x-itam-signature") ?? ""))) {
    return fail(403, "Not allowed.");
  }
  let parsed: FileDeleteRequest;
  try {
    parsed = JSON.parse(body) as FileDeleteRequest;
  } catch {
    return fail(400, "Bad request.");
  }
  if (
    !Array.isArray(parsed.keys) ||
    !Array.isArray(parsed.prefixes) ||
    typeof parsed.expiresAt !== "number" ||
    parsed.expiresAt < now ||
    !parsed.keys.every((key) => typeof key === "string" && isFileKey(key)) ||
    !parsed.prefixes.every((prefix) => typeof prefix === "string" && isTenantFilePrefix(prefix))
  ) {
    return fail(400, "Bad request.");
  }
  let deleted = 0;
  for (let index = 0; index < parsed.keys.length; index += 1000) {
    const chunk = parsed.keys.slice(index, index + 1000);
    await bucket.delete(chunk);
    deleted += chunk.length;
  }
  let more = false;
  for (const prefix of parsed.prefixes) {
    let cursor: string | undefined;
    for (let page = 0; page < LIST_PAGES_MAX; page += 1) {
      const listed = await bucket.list({ prefix, limit: 1000, ...(cursor ? { cursor } : {}) });
      const keys = listed.objects.map((object) => object.key);
      if (keys.length > 0) {
        await bucket.delete(keys);
        deleted += keys.length;
      }
      if (!listed.truncated || !listed.cursor) {
        cursor = undefined;
        break;
      }
      cursor = listed.cursor;
    }
    more ||= cursor !== undefined;
  }
  return json(200, { ok: true, deleted, more });
}

async function read(
  method: string,
  key: string,
  url: URL,
  bucket: FileBucket,
  secret: string,
  encryptionKey: string,
  now: number,
) {
  const expiresAt = await verifyFileRead(secret, key, url.searchParams.get("sig") ?? "", url.searchParams.get("exp"), now);
  if (expiresAt === false) {
    return fail(403, "This file link is invalid or has expired.");
  }
  const object = await bucket.get(key);
  if (!object || !object.body) {
    return fail(404, "File not found.");
  }
  if (isPlainStoredPurpose(key)) {
    const type = normalizeFileContentType(object.httpMetadata?.contentType) || "application/octet-stream";
    return new Response(method === "HEAD" ? null : object.body, {
      status: 200,
      headers: {
        ...CORS_HEADERS,
        "content-type": type,
        "content-length": String(object.size),
        "cache-control": expiresAt === null ? "private, max-age=31536000, immutable" : "private, max-age=3600",
        "x-content-type-options": "nosniff",
        "cross-origin-resource-policy": "cross-origin",
        "referrer-policy": "no-referrer",
        // Installers always download; a browser must never try to render one.
        "content-disposition": "attachment",
      },
    });
  }
  const opened = await decryptFile(encryptionKey, key, await new Response(object.body).arrayBuffer());
  if (!opened) {
    return fail(500, "That file could not be read.");
  }
  const stored = normalizeFileContentType(opened.contentType);
  const known = Object.values(FILE_PURPOSE_TYPES).some((types) => types.includes(stored));
  const contentType = known ? stored : "application/octet-stream";
  const headers: Record<string, string> = {
    ...CORS_HEADERS,
    "content-type": contentType,
    "content-length": String(opened.bytes.byteLength),
    // Keys never change content. Expiring links are cached no longer than they
    // last; permanent (branding) links can be cached for a year.
    "cache-control":
      expiresAt === null
        ? "private, max-age=31536000, immutable"
        : `private, max-age=${Math.max(0, Math.min(3600, Math.floor((expiresAt - now) / 1000)))}`,
    "x-content-type-options": "nosniff",
    "cross-origin-resource-policy": "cross-origin",
    "referrer-policy": "no-referrer",
    "content-disposition": known ? "inline" : "attachment",
  };
  // Files are served from the app's own origin, so an SVG must never run script
  // there. Chrome's PDF viewer refuses sandboxed documents, and PDFs cannot run
  // page script anyway, so they are the one exception.
  if (contentType !== "application/pdf") {
    headers["content-security-policy"] = "default-src 'none'; img-src data:; style-src 'unsafe-inline'; sandbox";
  }
  return new Response(method === "HEAD" ? null : (opened.bytes as BufferSource), { status: 200, headers });
}
