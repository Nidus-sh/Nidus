/**
 * Barcode types a camera scanner should read. On iOS these map to
 * AVFoundation `AVMetadataObject.ObjectType` values (qr, code128, code39,
 * ean13, ean8, upce, dataMatrix, pdf417; UPC-A is read as EAN-13).
 */
export const SCAN_BARCODE_TYPES = [
  "qr",
  "code128",
  "code39",
  "ean13",
  "ean8",
  "upc_a",
  "upc_e",
  "datamatrix",
  "pdf417",
] as const;

export type ScanBarcodeType = (typeof SCAN_BARCODE_TYPES)[number];

/**
 * The same code is accepted again only after it has been out of view
 * (no scan events for it) for this long, or after "Scan again".
 * A different code is accepted right away.
 */
export const SCAN_REPEAT_GAP_MS = 2000;

/** Longest code the lookup accepts (matches identifyInCompany). */
export const SCAN_CODE_MAX_LENGTH = 80;

// C0 and C1 control characters, including the GS (0x1D) FNC1 separator in
// GS1 payloads and the CR/LF a keyboard-wedge scanner appends.
const CONTROL_CHARS = /[\u0000-\u001F\u007F-\u009F]/g;
// AIM symbology identifier, for example `]Q1` (QR) or `]C1` (GS1-128).
const AIM_PREFIX = /^\][A-Za-z][0-9A-Za-z]/;

/**
 * Normalize raw scanned text before lookup.
 * - strips C0/C1 control characters and trims
 * - strips a leading AIM symbology identifier such as `]Q1` / `]d2`
 * - strips one pair of wrapping double quotes
 * - canonicalizes a `LOC:` / `SKU:` prefix (any case, spaces around the colon)
 * - uppercases the result (asset tags, SKUs, serials, and location codes are
 *   all looked up upper-case)
 * Returns "" when nothing usable remains or the code is too long. Never throws.
 */
export function normalizeScanCode(raw: unknown): string {
  if (typeof raw !== "string") {
    return "";
  }
  let text = raw.replace(CONTROL_CHARS, "").trim();
  if (AIM_PREFIX.test(text)) {
    text = text.slice(3).trim();
  }
  if (text.length >= 2 && text.startsWith('"') && text.endsWith('"')) {
    text = text.slice(1, -1).trim();
  }
  if (!text) {
    return "";
  }
  const prefixed = /^(LOC|SKU)\s*:\s*(.*)$/i.exec(text);
  const normalized = prefixed
    ? prefixed[2].trim()
      ? `${prefixed[1].toUpperCase()}:${prefixed[2].trim().toUpperCase()}`
      : ""
    : text.toUpperCase();
  return normalized.length > SCAN_CODE_MAX_LENGTH ? "" : normalized;
}

export type ScanGateState = { code: string | null; lastSeenAt: number };

export const INITIAL_SCAN_GATE: ScanGateState = { code: null, lastSeenAt: 0 };

/**
 * Decide whether a camera scan event should be handed to the screen.
 * Cameras fire many events per second while a code is in view, so the same
 * code is ignored until it has been out of view for `gapMs`. Pass
 * INITIAL_SCAN_GATE to reset ("Scan again").
 */
export function gateScan(
  state: ScanGateState,
  rawCode: unknown,
  now: number,
  gapMs = SCAN_REPEAT_GAP_MS,
): { accept: boolean; code: string; state: ScanGateState } {
  const code = normalizeScanCode(rawCode);
  if (!code) {
    return { accept: false, code, state };
  }
  if (code !== state.code) {
    return { accept: true, code, state: { code, lastSeenAt: now } };
  }
  const accept = now - state.lastSeenAt >= gapMs;
  return { accept, code, state: { code, lastSeenAt: now } };
}

export type ScanFieldKind = "sku" | "location" | "assetTag";

/**
 * Fill one form field from a normalized scan. `SKU:` and `LOC:` labels are
 * unwrapped for their own field and refused for the others, so a location
 * label scanned into the SKU box is caught instead of silently accepted.
 */
export function scanValueForField(
  code: string,
  field: ScanFieldKind,
): { ok: true; value: string } | { ok: false; reason: string } {
  const normalized = normalizeScanCode(code);
  if (!normalized) {
    return { ok: false, reason: "That code could not be read. Try again or type it." };
  }
  const prefixed = /^(SKU|LOC):(.+)$/.exec(normalized);
  const prefix = prefixed?.[1] ?? null;
  const value = prefixed?.[2] ?? normalized;
  if (field === "sku" && prefix === "LOC") {
    return { ok: false, reason: "That is a location label. Scan the item's SKU label." };
  }
  if (field === "location" && prefix === "SKU") {
    return { ok: false, reason: "That is a SKU label. Scan the location label." };
  }
  if (field === "assetTag" && prefix) {
    return {
      ok: false,
      reason: `That is a ${prefix === "LOC" ? "location" : "SKU"} label. Scan the asset tag.`,
    };
  }
  return { ok: true, value };
}
