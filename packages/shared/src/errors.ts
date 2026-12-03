/**
 * What people see when something fails. A message we wrote on purpose (an
 * `itamError` on the server, or an `Error` our own code throws) is shown as
 * it is. Anything else, including the backend's own wrapping such as
 * `[CONVEX M(assets:create)] [Request ID: …] Server Error`, is replaced by
 * the action's plain failure text and an error code, e.g.
 * "Could not save the asset. Error code NX-6C3B0F2A".
 *
 * The code comes from the backend request ID when there is one, so an
 * operator can find the request in the backend logs. The web app registers
 * a reporter (`setErrorReporter`) that records each code; operators look it
 * up on the platform console's Errors page.
 */

/** `NX-` and 8 uppercase hex characters. */
export const ERROR_CODE_PATTERN = /^NX-[0-9A-F]{8}$/;

export type ErrorReport = {
  code: string;
  /** Backend request ID, when the failure came from the server. */
  requestId?: string;
  /** e.g. `assets:create`. */
  functionName?: string;
  /** Q (query), M (mutation), A (action), H (HTTP). */
  functionKind?: string;
  /** The underlying message with the backend wrapping removed. May be blank in production. */
  detail: string;
  /** The text the person saw. */
  shown: string;
};

type Reporter = (report: ErrorReport) => void;
let reporter: Reporter | null = null;
const reported = new Set<string>();

/** The web app sets this once; tests and the server leave it unset. */
export function setErrorReporter(next: Reporter | null) {
  reporter = next;
}

/** Turns `nx-6c3b0f2a`, `6C3B0F2A` or ` NX-6C3B0F2A ` into `NX-6C3B0F2A`, or null. */
export function normalizeErrorCode(value: string) {
  const compact = value.trim().toUpperCase().replace(/\s+/g, "");
  const code = compact.startsWith("NX-") ? compact : `NX-${compact.replace(/^NX/, "")}`;
  return ERROR_CODE_PATTERN.test(code) ? code : null;
}

const WRAPPER = /\[CONVEX ([A-Z])\(([^)]*)\)\]/;
const REQUEST = /\[Request ID: ([^\]]+)\]/;

/** True when the message carries the backend's own wording rather than one of ours. */
export function hasBackendWording(message: string) {
  return WRAPPER.test(message) || REQUEST.test(message) || /\bConvexError\b|\bconvex\b/i.test(message);
}

/** The message without `[CONVEX …]`, `[Request ID: …]`, `Server Error`, `Uncaught Error:` and `Called by client`. */
export function stripBackendWording(message: string) {
  return message
    .replace(/\[CONVEX [A-Z]\([^)]*\)\]\s*/g, "")
    .replace(/\[Request ID: [^\]]*\]\s*/g, "")
    .replace(/^\s*Server Error\s*/i, "")
    .replace(/^\s*Uncaught (Convex)?Error:\s*/i, "")
    .replace(/\s*Called by client\s*$/i, "")
    .replace(/\s+at\s+\S+\s+\([^)]*\)/g, "")
    .trim();
}

function randomCode() {
  const bytes = new Uint8Array(4);
  globalThis.crypto.getRandomValues(bytes);
  return `NX-${[...bytes].map((byte) => byte.toString(16).padStart(2, "0")).join("").toUpperCase()}`;
}

/** The code for one failure: from the request ID when there is one, else random. */
export function errorCodeFor(requestId: string | undefined) {
  const hex = (requestId ?? "").replace(/[^0-9a-f]/gi, "").slice(0, 8);
  return hex.length === 8 ? `NX-${hex.toUpperCase()}` : randomCode();
}

/** The parts of a backend failure, for the report. */
export function describeFailure(error: unknown) {
  const message = error instanceof Error ? error.message : typeof error === "string" ? error : "";
  const wrapper = WRAPPER.exec(message);
  const request = REQUEST.exec(message);
  return {
    requestId: request?.[1]?.trim(),
    functionKind: wrapper?.[1],
    functionName: wrapper?.[2],
    detail: stripBackendWording(message).slice(0, 1000),
  };
}

function ownMessage(error: unknown) {
  if (error && typeof error === "object" && "data" in error) {
    const data = (error as { data: unknown }).data;
    if (data && typeof data === "object" && "message" in data && typeof data.message === "string" && data.message) {
      return data.message;
    }
    if (typeof data === "string" && data && !hasBackendWording(data)) {
      return data;
    }
  }
  if (error instanceof Error && error.message && !hasBackendWording(error.message)) {
    return error.message;
  }
  return null;
}

/**
 * The text to show for a failure. Our own messages pass through. Anything
 * else becomes `fallback` plus an error code, and is reported once.
 */
export function readConvexError(error: unknown, fallback: string) {
  const own = ownMessage(error);
  if (own) return own;
  const failure = describeFailure(error);
  const code = errorCodeFor(failure.requestId);
  const base = fallback.trim().replace(/[.!]?$/, ".");
  const shown = `${base} Error code ${code}`;
  if (reporter && !reported.has(code)) {
    reported.add(code);
    try {
      reporter({ code, ...failure, shown });
    } catch {
      // Reporting never gets in the way of showing the error.
    }
  }
  return shown;
}

/**
 * Records a failure whatever its message, for crashes a person sees on an
 * error page (our own messages are not reported by `readConvexError`).
 * Returns the code to show.
 */
export function reportFailure(error: unknown, shown: string) {
  const failure = describeFailure(error);
  const code = errorCodeFor(failure.requestId);
  if (reporter && !reported.has(code)) {
    reported.add(code);
    try {
      reporter({ code, ...failure, shown });
    } catch {
      // Reporting never gets in the way of showing the error.
    }
  }
  return code;
}

/** Same as `readConvexError`, named for code that is not about the backend. */
export const readError = readConvexError;
