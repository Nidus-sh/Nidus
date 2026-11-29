/**
 * Security headers for every response the Worker sends (pages, API, SCIM,
 * files; added in `src/start.ts`) and, through `public/_headers`, for static files.
 *
 * - No page may be framed by another site (clickjacking on admin pages).
 * - HSTS on https only, so local http dev keeps working.
 * - Referrers leave the site as the origin only.
 * - Camera stays available to this origin for QR and barcode scanning;
 *   other powerful features are off.
 * - Forms only post back to this site.
 */
export const PERMISSIONS_POLICY = [
  "camera=(self)",
  "microphone=()",
  "geolocation=()",
  "payment=()",
  "usb=()",
  "serial=()",
  "bluetooth=()",
  "magnetometer=()",
  "gyroscope=()",
  "accelerometer=()",
  "interest-cohort=()",
].join(", ");

export const CONTENT_SECURITY_POLICY = "frame-ancestors 'none'; base-uri 'self'; object-src 'none'; form-action 'self'";

export function securityHeaders(protocol: string): Record<string, string> {
  const headers: Record<string, string> = {
    "X-Frame-Options": "DENY",
    "Content-Security-Policy": CONTENT_SECURITY_POLICY,
    "Referrer-Policy": "strict-origin-when-cross-origin",
    "Permissions-Policy": PERMISSIONS_POLICY,
    "X-Content-Type-Options": "nosniff",
  };
  if (protocol === "https:") {
    headers["Strict-Transport-Security"] = "max-age=31536000; includeSubDomains";
  }
  return headers;
}

/**
 * Adds the security headers a response does not already set (a route's own
 * header wins, like the sandbox CSP on uploaded files). Responses from
 * `fetch()` or `Response.redirect()` have read-only headers, so those are copied first.
 */
export function withSecurityHeaders(response: Response, protocol: string): Response {
  const missing = Object.entries(securityHeaders(protocol)).filter(([name]) => !response.headers.has(name));
  if (!missing.length) return response;
  try {
    for (const [name, value] of missing) response.headers.set(name, value);
    return response;
  } catch {
    const copy = new Response(response.body, response);
    for (const [name, value] of missing) copy.headers.set(name, value);
    return copy;
  }
}
