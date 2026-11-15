import { createFileRoute } from "@tanstack/react-router";

/**
 * Public API v1 (module `api`). Forwards GET, POST and PATCH with the caller's API
 * key to the Convex HTTP route, without cookies, so the API lives on the
 * company's own site (https://nidus.sh/api/v1/...).
 */
async function forward(request: Request) {
  const siteUrl = import.meta.env.VITE_CONVEX_SITE_URL;
  if (!siteUrl) {
    return new Response(JSON.stringify({ error: "The API is not configured." }), { status: 503, headers: { "content-type": "application/json" } });
  }
  const url = new URL(request.url);
  const method = request.method.toUpperCase();
  const body = method === "GET" ? undefined : await request.text();
  if (body && body.length > 50_000) {
    return new Response(JSON.stringify({ error: "Request is too large." }), { status: 413, headers: { "content-type": "application/json" } });
  }
  const upstream = await fetch(`${siteUrl.replace(/\/+$/, "")}${url.pathname}${url.search}`, {
    method,
    headers: {
      accept: "application/json",
      ...(body !== undefined ? { "content-type": "application/json" } : {}),
      ...(request.headers.get("authorization") ? { authorization: request.headers.get("authorization")! } : {}),
    },
    ...(body !== undefined ? { body } : {}),
  });
  return new Response(upstream.body, {
    status: upstream.status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", "x-robots-tag": "noindex" },
  });
}

export const Route = createFileRoute("/api/v1/$")({
  server: {
    handlers: {
      GET: ({ request }) => forward(request),
      POST: ({ request }) => forward(request),
      PATCH: ({ request }) => forward(request),
    },
  },
});
