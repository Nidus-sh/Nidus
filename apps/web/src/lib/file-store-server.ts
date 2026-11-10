import { handleFileRequest, type FileBucket } from "@itam/shared";

/**
 * Server-only glue between the Worker's R2 binding (`FILES`) and the shared
 * `/files/*` handler. Uploaded photos, invoices, logos and favicons live in
 * R2, not Convex storage (see packages/convex/convex/lib/files.ts).
 */
async function fileStoreDeps() {
  try {
    const { env } = await import("cloudflare:workers");
    const secret = typeof env.ITAM_FILES_SECRET === "string" ? env.ITAM_FILES_SECRET.trim() : "";
    const encryptionKey = typeof env.ITAM_FILES_ENCRYPTION_KEY === "string" ? env.ITAM_FILES_ENCRYPTION_KEY.trim() : "";
    return {
      bucket: (env.FILES as FileBucket | undefined) ?? null,
      secret: secret || null,
      encryptionKey: encryptionKey || null,
    };
  } catch {
    return { bucket: null, secret: null, encryptionKey: null };
  }
}

export async function serveFileRequest(request: Request): Promise<Response> {
  return await handleFileRequest(request, await fileStoreDeps());
}

/**
 * Fetch a stored file by its signed URL. A `/files/` URL is answered from the
 * bucket directly, because a Worker cannot reliably fetch its own route.
 */
export async function fetchStoredFile(url: string): Promise<Response> {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return new Response(null, { status: 400 });
  }
  if (parsed.pathname.startsWith("/files/")) {
    const deps = await fileStoreDeps();
    if (deps.bucket && deps.secret && deps.encryptionKey) {
      return await handleFileRequest(new Request(parsed, { method: "GET" }), deps);
    }
  }
  return await fetch(url);
}
