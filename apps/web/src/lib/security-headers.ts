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
 * - Pages get a full CSP (`pageContentSecurityPolicy`): scripts only with this
 *   response's nonce (and what they load), connections only to Convex,
 *   PostHog, R2 and the apex that serves signed file links. Uploaded files (`/files/*`) set their own headers and can
 *   be framed by our own pages (the invoice PDF preview).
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

/** For responses that are not pages (API, JSON, static files): nothing in them runs, so only the framing rules matter. */
export const CONTENT_SECURITY_POLICY = "frame-ancestors 'none'; base-uri 'self'; object-src 'none'; form-action 'self'";

/**
 * DYMO Connect's web service on the user's own computer (`lib/dymo-connect.ts`
 * probes ports 41951-41960 on 127.0.0.1, then localhost). CSP has no port
 * ranges, so each port is listed.
 */
const DYMO_CONNECT_SOURCES = ["127.0.0.1", "localhost"]
  .flatMap((host) => Array.from({ length: 10 }, (_, i) => `https://${host}:${41951 + i}`))
  .join(" ");

/**
 * Where signed file links point: Convex signs them for the apex
 * (`ITAM_FILES_ORIGIN`, https://nidus.sh on prod), and company pages live on
 * `{slug}.nidus.sh`. Without it a company page cannot fetch an invoice for the
 * month-end zip, upload a photo or frame a PDF preview. The links are signed,
 * and the apex is our own Worker.
 */
function filesOrigin() {
  let apex: unknown;
  try {
    // Vite inlines this value; under plain Node (the tests) `import.meta.env` is undefined.
    apex = import.meta.env.VITE_APEX_DOMAIN;
  } catch {
    apex = undefined;
  }
  return `https://${(typeof apex === "string" && apex.trim().toLowerCase()) || "nidus.sh"}`;
}

/**
 * The CSP for an HTML page. `strict-dynamic` lets the nonced scripts (the
 * router's own, the theme script, the marketing kit) load the rest of the app;
 * `wasm-unsafe-eval` is for the zxing barcode reader. Styles stay inline
 * because React writes `style` attributes.
 */
export function pageContentSecurityPolicy(nonce: string) {
  const files = filesOrigin();
  return [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic' 'wasm-unsafe-eval'`,
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
    "font-src 'self' data: https://fonts.gstatic.com",
    "img-src 'self' data: blob: https:",
    "media-src 'self' blob:",
    `connect-src 'self' ${files} https://*.convex.cloud wss://*.convex.cloud https://*.convex.site https://*.posthog.com https://*.r2.cloudflarestorage.com ${DYMO_CONNECT_SOURCES}`,
    "worker-src 'self' blob:",
    `frame-src 'self' ${files} blob:`,
    "manifest-src 'self'",
    CONTENT_SECURITY_POLICY,
  ].join("; ");
}

/** A fresh nonce for one response: 16 random bytes, base64. */
export function createCspNonce() {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  return btoa(String.fromCharCode(...bytes));
}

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

type HeaderOptions = {
  /** An HTML page's nonce: the page gets the full CSP. */
  nonce?: string;
  /** An uploaded file: it sets its own headers, and our pages frame PDFs, so only HSTS is added. */
  file?: boolean;
};

/**
 * Adds the security headers a response does not already set (a route's own
 * header wins, like the sandbox CSP on uploaded files). Responses from
 * `fetch()` or `Response.redirect()` have read-only headers, so those are copied first.
 */
export function withSecurityHeaders(response: Response, protocol: string, options: HeaderOptions = {}): Response {
  const all = securityHeaders(protocol);
  if (options.nonce) all["Content-Security-Policy"] = pageContentSecurityPolicy(options.nonce);
  const wanted = options.file
    ? Object.entries(all).filter(([name]) => name === "Strict-Transport-Security")
    : Object.entries(all);
  const missing = wanted.filter(([name]) => !response.headers.has(name));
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
