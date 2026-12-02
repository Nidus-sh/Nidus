import { createFileRoute } from "@tanstack/react-router";
import { readLimitedText } from "~/lib/request-body";
import { WORKER_PROOF_HEADER, workerProof } from "~/lib/worker-proxy";

/**
 * SCIM 2.0 (module `scim`). Forwards identity-provider requests with their
 * bearer token to the Convex HTTP route, without cookies, so the SCIM base
 * URL is the company's own site: https://<site>/scim/v2.
 */
async function forward(request: Request) {
  const siteUrl = import.meta.env.VITE_CONVEX_SITE_URL;
  if (!siteUrl) {
    return new Response(JSON.stringify({ detail: "SCIM is not configured." }), { status: 503, headers: { "content-type": "application/scim+json" } });
  }
  const url = new URL(request.url);
  const method = request.method.toUpperCase();
  const body = method === "GET" || method === "DELETE" ? undefined : await readLimitedText(request, 100_000);
  if (body === null) {
    return new Response(JSON.stringify({ detail: "Request is too large." }), { status: 413, headers: { "content-type": "application/scim+json" } });
  }
  // Convex trusts x-forwarded-host (for SCIM meta.location) only with the Worker's proof.
  const proof = await workerProof();
  const upstream = await fetch(`${siteUrl.replace(/\/+$/, "")}${url.pathname}${url.search}`, {
    method,
    headers: {
      accept: "application/scim+json",
      "content-type": "application/scim+json",
      "x-forwarded-host": url.host,
      ...(proof ? { [WORKER_PROOF_HEADER]: proof } : {}),
      ...(request.headers.get("authorization") ? { authorization: request.headers.get("authorization")! } : {}),
    },
    ...(body !== undefined ? { body } : {}),
  });
  return new Response(upstream.status === 204 ? null : upstream.body, {
    status: upstream.status,
    headers: { "content-type": "application/scim+json; charset=utf-8", "cache-control": "no-store", "x-robots-tag": "noindex" },
  });
}

export const Route = createFileRoute("/scim/v2/$")({
  server: {
    handlers: {
      GET: ({ request }) => forward(request),
      POST: ({ request }) => forward(request),
      PUT: ({ request }) => forward(request),
      PATCH: ({ request }) => forward(request),
      DELETE: ({ request }) => forward(request),
    },
  },
});
