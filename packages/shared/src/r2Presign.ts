/**
 * Presigned R2 (S3 API) URLs, signed with AWS Signature Version 4 using
 * WebCrypto only, so it runs in the Worker with no SDK. Used for installers,
 * which are too large to pass through a Worker request body (100 MB on most
 * Cloudflare plans): the browser PUTs the file straight to the bucket.
 *
 * The R2 API token (access key id and secret) is a Worker-only secret, the
 * same as the files encryption key; Convex never sees it.
 */

export type R2Credentials = {
  accountId: string;
  bucket: string;
  accessKeyId: string;
  secretAccessKey: string;
};

const encoder = new TextEncoder();

function hex(bytes: ArrayBuffer): string {
  return [...new Uint8Array(bytes)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

async function sha256(text: string): Promise<string> {
  return hex(await crypto.subtle.digest("SHA-256", encoder.encode(text)));
}

async function hmac(key: ArrayBuffer | Uint8Array, message: string): Promise<ArrayBuffer> {
  const imported = await crypto.subtle.importKey("raw", key as BufferSource, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return await crypto.subtle.sign("HMAC", imported, encoder.encode(message));
}

/** RFC 3986 encoding as SigV4 wants it (`encodeURIComponent` leaves !'()* alone). */
function uriEncode(value: string): string {
  return encodeURIComponent(value).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
}

function amzDate(now: number): { date: string; stamp: string } {
  const iso = new Date(now).toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
  return { stamp: iso, date: iso.slice(0, 8) };
}

/**
 * A presigned URL for one S3 request. `headers` are the headers the client
 * must send exactly (they are signed); `host` is always signed. The payload
 * is unsigned, as presigned uploads require.
 */
export async function presignS3Url(input: {
  method: "GET" | "PUT";
  host: string;
  path: string;
  region: string;
  accessKeyId: string;
  secretAccessKey: string;
  expiresSeconds: number;
  now: number;
  headers?: Record<string, string>;
}): Promise<string> {
  const { date, stamp } = amzDate(input.now);
  const scope = `${date}/${input.region}/s3/aws4_request`;
  const headers: Record<string, string> = { host: input.host };
  for (const [name, value] of Object.entries(input.headers ?? {})) {
    headers[name.toLowerCase()] = value.trim();
  }
  const names = Object.keys(headers).sort();
  const signedHeaders = names.join(";");
  const query: [string, string][] = [
    ["X-Amz-Algorithm", "AWS4-HMAC-SHA256"],
    ["X-Amz-Credential", `${input.accessKeyId}/${scope}`],
    ["X-Amz-Date", stamp],
    ["X-Amz-Expires", String(input.expiresSeconds)],
    ["X-Amz-SignedHeaders", signedHeaders],
  ];
  const canonicalQuery = query
    .map(([key, value]) => [uriEncode(key), uriEncode(value)] as const)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([key, value]) => `${key}=${value}`)
    .join("&");
  const canonicalPath = input.path.split("/").map(uriEncode).join("/");
  const canonicalRequest = [
    input.method,
    canonicalPath,
    canonicalQuery,
    names.map((name) => `${name}:${headers[name]}\n`).join(""),
    signedHeaders,
    "UNSIGNED-PAYLOAD",
  ].join("\n");
  const stringToSign = ["AWS4-HMAC-SHA256", stamp, scope, await sha256(canonicalRequest)].join("\n");
  let key = await hmac(encoder.encode(`AWS4${input.secretAccessKey}`), date);
  key = await hmac(key, input.region);
  key = await hmac(key, "s3");
  key = await hmac(key, "aws4_request");
  const signature = hex(await hmac(key, stringToSign));
  return `https://${input.host}${canonicalPath}?${canonicalQuery}&X-Amz-Signature=${signature}`;
}

/** A presigned PUT of `key` into the bucket, with its content type fixed. */
export async function presignR2Put(
  credentials: R2Credentials,
  key: string,
  contentType: string,
  expiresSeconds: number,
  now = Date.now(),
): Promise<string> {
  return await presignS3Url({
    method: "PUT",
    host: `${credentials.accountId}.r2.cloudflarestorage.com`,
    path: `/${credentials.bucket}/${key}`,
    region: "auto",
    accessKeyId: credentials.accessKeyId,
    secretAccessKey: credentials.secretAccessKey,
    expiresSeconds,
    now,
    headers: { "content-type": contentType },
  });
}
