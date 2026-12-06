import { verifyWorkerProxyToken } from "@itam/shared";

const IPV4 = /^(?:\d{1,3}\.){3}\d{1,3}$/;
const IPV6 = /^[0-9a-f:]{3,64}$/;

/** Header the web Worker sets to the visitor's address (from Cloudflare's cf-connecting-ip). */
export const WORKER_CLIENT_IP_HEADER = "x-itam-client-ip";
/** Header carrying the Worker's proof (see `workerProxyToken` in @itam/shared). */
export const WORKER_PROOF_HEADER = "x-itam-worker";

/** True when the request carries the web Worker's proof header. */
export async function requestFromWorker(request: Request | undefined) {
  const secret = process.env.ITAM_FILES_SECRET?.trim();
  if (!request || !secret) {
    return false;
  }
  return await verifyWorkerProxyToken(secret, request.headers.get(WORKER_PROOF_HEADER));
}

/**
 * The visitor's address, only when the request came through the web Worker.
 * Anyone can call the Convex site URL directly and set cf-connecting-ip,
 * x-real-ip or x-forwarded-for to anything, so those are never trusted. Without
 * the Worker's proof this returns null and only per-account limits apply.
 */
export async function clientIpFromRequest(request: Request | undefined) {
  if (!(await requestFromWorker(request))) {
    return null;
  }
  return normalizeClientIp(request!.headers.get(WORKER_CLIENT_IP_HEADER));
}

export function normalizeClientIp(value: string | null | undefined) {
  if (!value) {
    return null;
  }
  const trimmed = value.trim().toLowerCase();
  if (IPV4.test(trimmed)) {
    if (trimmed.split(".").some((part) => Number(part) > 255)) {
      return null;
    }
    return trimmed;
  }
  if (IPV6.test(trimmed) && trimmed.includes(":")) {
    return trimmed;
  }
  return null;
}
