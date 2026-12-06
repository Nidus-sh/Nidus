/**
 * The host a request was sent to. The Worker's own URL, never `X-Forwarded-Host`
 * or `Host` from the client: those can be forged, and cached responses
 * (manifest, robots.txt, sitemap.xml) would then serve one company's answer to everyone.
 */
export function requestHost(request: Request) {
  return new URL(request.url).host;
}

/**
 * A copy of the request whose `x-itam-company` header and `itam_company`
 * cookie both name `slug`, replacing whatever the client sent.
 */
export function pinCompany(request: Request, slug: string) {
  const headers = new Headers(request.headers);
  headers.set("x-itam-company", slug);
  const others = (headers.get("cookie") ?? "")
    .split(";")
    .map((part) => part.trim())
    .filter((part) => part && !part.startsWith("itam_company="));
  headers.set("cookie", [...others, `itam_company=${encodeURIComponent(slug)}`].join("; "));
  return new Request(request, { headers });
}
