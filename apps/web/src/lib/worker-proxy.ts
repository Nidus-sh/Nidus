import { workerProxyToken } from "@itam/shared";

/**
 * Headers that prove a request to Convex came through this Worker, plus the
 * visitor's address. Convex only trusts a client IP (rate limits) or runs the
 * contact form when the proof matches. See packages/convex/convex/lib/clientIp.ts.
 */
export const WORKER_CLIENT_IP_HEADER = "x-itam-client-ip";
export const WORKER_PROOF_HEADER = "x-itam-worker";

async function filesSecret(): Promise<string | null> {
  try {
    const { env } = await import("cloudflare:workers");
    const secret = typeof env.ITAM_FILES_SECRET === "string" ? env.ITAM_FILES_SECRET.trim() : "";
    return secret || null;
  } catch {
    return null;
  }
}

let cachedProof: { secret: string; token: Promise<string> } | null = null;

export async function workerProof(): Promise<string | null> {
  const secret = await filesSecret();
  if (!secret) return null;
  if (!cachedProof || cachedProof.secret !== secret) {
    cachedProof = { secret, token: workerProxyToken(secret) };
  }
  return await cachedProof.token;
}

/**
 * Copies a browser request for Convex: drops any proof or IP header the
 * browser sent, then adds the real ones. Cloudflare sets cf-connecting-ip on
 * requests that reach the Worker, and a browser cannot override it there.
 */
export async function withWorkerProof(request: Request): Promise<Request> {
  const headers = new Headers(request.headers);
  headers.delete(WORKER_PROOF_HEADER);
  headers.delete(WORKER_CLIENT_IP_HEADER);
  const proof = await workerProof();
  if (proof) {
    headers.set(WORKER_PROOF_HEADER, proof);
    const ip = request.headers.get("cf-connecting-ip")?.trim();
    if (ip) headers.set(WORKER_CLIENT_IP_HEADER, ip);
  }
  return new Request(request, { headers });
}
