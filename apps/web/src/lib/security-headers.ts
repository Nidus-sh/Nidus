/**
 * Security headers for every page the app renders (set in `__root.tsx`) and,
 * through `public/_headers`, for static files.
 *
 * - No page may be framed by another site (clickjacking on admin pages).
 * - HSTS on https only, so local http dev keeps working.
 * - Referrers leave the site as the origin only.
 * - Camera stays available to this origin for QR and barcode scanning;
 *   other powerful features are off.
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

export function securityHeaders(protocol: string): Record<string, string> {
  const headers: Record<string, string> = {
    "X-Frame-Options": "DENY",
    "Content-Security-Policy": "frame-ancestors 'none'; base-uri 'self'; object-src 'none'",
    "Referrer-Policy": "strict-origin-when-cross-origin",
    "Permissions-Policy": PERMISSIONS_POLICY,
    "X-Content-Type-Options": "nosniff",
  };
  if (protocol === "https:") {
    headers["Strict-Transport-Security"] = "max-age=31536000; includeSubDomains";
  }
  return headers;
}
