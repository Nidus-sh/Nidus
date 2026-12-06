export const DEFAULT_RETURN_PATH = "/dashboard";

const MAX_RETURN_PATH_LENGTH = 2048;

/**
 * A safe same-origin path to return to after sign-in.
 * Anything that could leave the origin (absolute URL, protocol-relative
 * `//host`, backslash tricks, encoded slashes) or loop back to sign-in
 * falls back to the dashboard. The value is a path only, never an origin.
 */
export function sanitizeReturnPath(input: unknown): string {
  if (typeof input !== "string") {
    return DEFAULT_RETURN_PATH;
  }
  const value = input;
  if (!value || value.length > MAX_RETURN_PATH_LENGTH) {
    return DEFAULT_RETURN_PATH;
  }
  // No whitespace or control characters anywhere; browsers strip some of
  // them, which can turn a checked value into a different URL.
  if (/[\s\u0000-\u001f\u007f]/.test(value)) {
    return DEFAULT_RETURN_PATH;
  }
  // Backslashes are path separators to browsers: reject outright.
  if (value.includes("\\")) {
    return DEFAULT_RETURN_PATH;
  }
  // Must be a root-relative path with exactly one leading slash.
  if (!value.startsWith("/") || value.startsWith("//")) {
    return DEFAULT_RETURN_PATH;
  }
  // Reject an encoded slash/backslash right after the leading slash
  // (`/%2fevil.example` decodes to `//evil.example` on some servers).
  const afterSlash = value.slice(1, 4).toLowerCase();
  if (afterSlash.startsWith("%2f") || afterSlash.startsWith("%5c")) {
    return DEFAULT_RETURN_PATH;
  }
  if (value.includes("://")) {
    return DEFAULT_RETURN_PATH;
  }
  const pathname = value.split(/[?#]/)[0] ?? "";
  // Never return to the sign-in page itself; that would loop after sign-in.
  if (pathname === "/sign-in" || pathname === "/sign-in/") {
    return DEFAULT_RETURN_PATH;
  }
  return value;
}
