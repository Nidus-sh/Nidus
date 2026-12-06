import { githubReleaseFromRedirectPath, handleFileRequest, type FileBucket } from "@itam/shared";
import { directUploadCredentials, fileSecrets } from "./file-secrets";

/**
 * Server-only glue between the Worker's R2 binding (`FILES`) and the shared
 * `/files/*` handler. Uploaded photos, invoices, logos and favicons live in
 * R2, not Convex storage (see packages/convex/convex/lib/files.ts).
 */
async function fileStoreDeps() {
  try {
    const { env } = await import("cloudflare:workers");
    const { secret, encryptionKey } = fileSecrets(env);
    return { bucket: (env.FILES as FileBucket | undefined) ?? null, secret, encryptionKey, direct: directUploadCredentials(env) };
  } catch {
    return { bucket: null, secret: null, encryptionKey: null, direct: null };
  }
}

export async function serveFileRequest(request: Request): Promise<Response> {
  const pathname = new URL(request.url).pathname;
  if (pathname.startsWith("/files/github-release/")) {
    if (request.method !== "GET" && request.method !== "HEAD") {
      return new Response(null, { status: 405, headers: { Allow: "GET, HEAD" } });
    }
    const target = githubReleaseFromRedirectPath(pathname);
    if (!target) return new Response("Not found", { status: 404 });
    return new Response(null, {
      status: 302,
      headers: { Location: target, "Cache-Control": "public, max-age=300" },
    });
  }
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
