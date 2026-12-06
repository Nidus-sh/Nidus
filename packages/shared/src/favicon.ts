/** Largest company favicon upload, in bytes (256 KB). Tab icons are tiny. */
export const FAVICON_MAX_BYTES = 256 * 1024;

/** Smallest side we recommend for a raster favicon; checked in the browser only. */
export const FAVICON_RECOMMENDED_MIN_PX = 64;

/** Upload types a company favicon may use, keyed by MIME type. */
export const FAVICON_CONTENT_TYPES = [
  "image/png",
  "image/svg+xml",
  "image/x-icon",
  "image/vnd.microsoft.icon",
] as const;

export type FaviconContentType = (typeof FAVICON_CONTENT_TYPES)[number];

export type FaviconFileCheck = { ok: true; contentType: FaviconContentType } | { ok: false; message: string };

function guessFromName(name: string | undefined): FaviconContentType | null {
  const lower = (name ?? "").toLowerCase();
  if (lower.endsWith(".png")) return "image/png";
  if (lower.endsWith(".svg")) return "image/svg+xml";
  if (lower.endsWith(".ico")) return "image/x-icon";
  return null;
}

/**
 * Checks a favicon upload's type and size. Shared by the Branding form (before
 * upload) and the Convex mutation (against the stored file's metadata), so
 * both reject the same files with the same message. Browsers sometimes send an
 * empty type for .ico files, so the file name is a fallback in the browser.
 */
export function checkFaviconFile(file: {
  contentType: string | null | undefined;
  size: number;
  name?: string;
}): FaviconFileCheck {
  const raw = (file.contentType ?? "").split(";")[0]!.trim().toLowerCase();
  const contentType =
    (FAVICON_CONTENT_TYPES as readonly string[]).includes(raw)
      ? (raw as FaviconContentType)
      : raw === "" || raw === "application/octet-stream"
        ? guessFromName(file.name)
        : null;
  if (!contentType) {
    return { ok: false, message: "Favicon must be a PNG, SVG, or ICO file." };
  }
  if (!Number.isFinite(file.size) || file.size <= 0) {
    return { ok: false, message: "That favicon file is empty." };
  }
  if (file.size > FAVICON_MAX_BYTES) {
    return { ok: false, message: "Favicon must be 256 KB or smaller." };
  }
  return { ok: true, contentType };
}
