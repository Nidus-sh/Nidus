import { createFileRoute } from "@tanstack/react-router";

/**
 * Public API v1 (module `api`). Forwards GET requests with the caller's API
 * key to the Convex HTTP route, without cookies, so the API lives on the
 * company's own site (https://nidus.sh/api/v1/...).
 */
async function forward(request: Request) {
  const siteUrl = import.meta.env.VITE_CONVEX_SITE_URL;
  if (!siteUrl) {
    return new Response(JSON.stringify({ error: "The API is not configured." }), { status: 503, headers: { "content-type": "application/json" } });
  }
  const url = new URL(request.url);
  const upstream = await fetch(`${siteUrl.replace(/\/+$/, "")}${url.pathname}${url.search}`, {
    method: "GET",
    headers: {
      accept: "application/json",
      ...(request.headers.get("authorization") ? { authorization: request.headers.get("authorization")! } : {}),
    },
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
    },
  },
});
