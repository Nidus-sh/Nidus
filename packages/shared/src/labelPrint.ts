import { renderSVG } from "uqr";

/**
 * Dymo LabelWriter stock the label printer supports. Dimensions are the
 * label as laid out (long edge horizontal, QR on the left); `nominal` is how
 * Dymo lists the size on the box.
 */
export const LABEL_SIZE_IDS = ["30334", "30336", "30252", "30347"] as const;
export type LabelSizeId = (typeof LABEL_SIZE_IDS)[number];

export type LabelSize = {
  id: LabelSizeId;
  name: string;
  nominal: string;
  widthIn: number;
  heightIn: number;
};

export const LABEL_SIZES: Record<LabelSizeId, LabelSize> = {
  "30334": {
    id: "30334",
    name: "Dymo 30334 Multipurpose",
    nominal: '2-1/4" x 1-1/4"',
    widthIn: 2.25,
    heightIn: 1.25,
  },
  "30336": {
    id: "30336",
    name: "Dymo 30336 Small multipurpose",
    nominal: '1" x 2-1/8"',
    widthIn: 2.125,
    heightIn: 1,
  },
  "30252": {
    id: "30252",
    name: "Dymo 30252 Address",
    nominal: '1-1/8" x 3-1/2"',
    widthIn: 3.5,
    heightIn: 1.125,
  },
  "30347": {
    id: "30347",
    name: "Dymo 30347 Book spine",
    nominal: '1" x 1-1/2"',
    widthIn: 1.5,
    heightIn: 1,
  },
};

export const DEFAULT_LABEL_SIZE_ID: LabelSizeId = "30334";
export const LABEL_COPIES_MAX = 50;
export const LABEL_SHEET_MAX = 500;
const POINTS_PER_INCH = 72;

export function isLabelSizeId(value: unknown): value is LabelSizeId {
  return typeof value === "string" && (LABEL_SIZE_IDS as readonly string[]).includes(value);
}

export function labelSizeLabel(id: LabelSizeId) {
  const size = LABEL_SIZES[id];
  return `${size.id} (${size.nominal})`;
}

/** Page size in PostScript points (1/72 in), as expo-print expects. */
export function labelSizePoints(id: LabelSizeId) {
  const size = LABEL_SIZES[id];
  return {
    width: Math.round(size.widthIn * POINTS_PER_INCH),
    height: Math.round(size.heightIn * POINTS_PER_INCH),
  };
}

/** Only these characters are encoded into a QR label. */
export const SAFE_LABEL_PAYLOAD = /^[A-Za-z0-9:._/-]{1,80}$/;

export function isSafeLabelPayload(payload: unknown): payload is string {
  return typeof payload === "string" && SAFE_LABEL_PAYLOAD.test(payload);
}

/** QR code SVG for a safe payload, or null when the payload is rejected. */
export function labelQrSvg(payload: string): string | null {
  if (!isSafeLabelPayload(payload)) {
    return null;
  }
  return renderSVG(payload, { ecc: "M", border: 1 });
}

export function escapeLabelText(value: string) {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export type LabelContent = {
  /** QR payload, e.g. an asset tag, `SKU:ABC`, or `LOC:SHELF-1`. */
  payload: string;
  /** Large text; defaults to the payload. */
  code?: string;
  /** Asset, item, or location name. */
  name?: string;
};

export type LabelSheetInput = {
  labels: LabelContent[];
  sizeId?: LabelSizeId;
  copies?: number;
  /** Company name printed small under the text. */
  brand?: string;
  title?: string;
};

export type LabelSheet =
  | {
      ok: true;
      html: string;
      sizeId: LabelSizeId;
      widthPt: number;
      heightPt: number;
      count: number;
      rejected: string[];
    }
  | { ok: false; error: string; rejected: string[] };

function clampCopies(copies: number | undefined) {
  if (copies === undefined || !Number.isFinite(copies)) {
    return 1;
  }
  return Math.min(LABEL_COPIES_MAX, Math.max(1, Math.floor(copies)));
}

function cleanText(value: string | undefined, max: number) {
  const text = (value ?? "").replace(/[\u0000-\u001F\u007F-\u009F]/g, " ").replace(/\s+/g, " ").trim();
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

function round(value: number) {
  return Math.round(value * 1000) / 1000;
}

/**
 * Build a self-contained HTML document with one label per page. The
 * `@page` rule sets the exact label size with no margin, so browsers and
 * expo-print produce a page that matches the Dymo stock.
 */
export function buildLabelSheet(input: LabelSheetInput): LabelSheet {
  const sizeId = input.sizeId && isLabelSizeId(input.sizeId) ? input.sizeId : DEFAULT_LABEL_SIZE_ID;
  const size = LABEL_SIZES[sizeId];
  const copies = clampCopies(input.copies);
  const rejected: string[] = [];
  const valid: LabelContent[] = [];
  for (const label of input.labels) {
    if (isSafeLabelPayload(label.payload)) {
      valid.push(label);
    } else {
      rejected.push(String(label.payload ?? ""));
    }
  }
  if (valid.length === 0) {
    return {
      ok: false,
      error: "Nothing to print. Labels need a tag, SKU, or location code using letters, numbers, and : . _ / -.",
      rejected,
    };
  }
  if (valid.length * copies > LABEL_SHEET_MAX) {
    return {
      ok: false,
      error: `That is more than ${LABEL_SHEET_MAX} labels. Print fewer copies or fewer labels at a time.`,
      rejected,
    };
  }

  const pad = 0.06;
  const gap = 0.07;
  const qr = Math.min(size.heightIn - pad * 2, size.widthIn * 0.45);
  const textWidthPt = (size.widthIn - qr - gap - pad * 2) * POINTS_PER_INCH;
  const heightPt = size.heightIn * POINTS_PER_INCH;
  const codePt = round(Math.min(heightPt * 0.16, textWidthPt / 5.5));
  const namePt = round(Math.max(5.5, Math.min(heightPt * 0.1, codePt * 0.7)));
  const brandPt = round(Math.max(5, Math.min(heightPt * 0.075, namePt * 0.85)));
  const nameLines = size.heightIn >= 1.1 ? 3 : 2;
  const brand = cleanText(input.brand, 60);

  const pages: string[] = [];
  for (const label of valid) {
    const svg = labelQrSvg(label.payload) ?? "";
    const code = cleanText(label.code ?? label.payload, 80) || label.payload;
    const name = cleanText(label.name, 120);
    const page = [
      '<section class="label">',
      `<div class="qr">${svg}</div>`,
      '<div class="text">',
      `<div class="code">${escapeLabelText(code)}</div>`,
      name ? `<div class="name">${escapeLabelText(name)}</div>` : "",
      brand ? `<div class="brand">${escapeLabelText(brand)}</div>` : "",
      "</div>",
      "</section>",
    ].join("");
    for (let i = 0; i < copies; i += 1) {
      pages.push(page);
    }
  }

  const w = `${size.widthIn}in`;
  const h = `${size.heightIn}in`;
  const css = `
@page { size: ${w} ${h}; margin: 0; }
* { box-sizing: border-box; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
html, body { margin: 0; padding: 0; background: #fff; }
body { font-family: -apple-system, "Helvetica Neue", Helvetica, Arial, sans-serif; color: #000; }
.label { width: ${w}; height: ${h}; padding: ${pad}in; display: flex; align-items: center; gap: ${gap}in; overflow: hidden; break-after: page; page-break-after: always; }
.label:last-child { break-after: auto; page-break-after: auto; }
.qr { flex: 0 0 ${round(qr)}in; width: ${round(qr)}in; height: ${round(qr)}in; }
.qr svg { display: block; width: 100%; height: 100%; }
.text { flex: 1 1 auto; min-width: 0; max-height: 100%; display: flex; flex-direction: column; justify-content: center; gap: 1pt; overflow: hidden; }
.code { font-family: "SF Mono", Menlo, Consolas, "Liberation Mono", monospace; font-weight: 700; font-size: ${codePt}pt; line-height: 1.05; overflow-wrap: anywhere; word-break: break-all; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
.name { font-size: ${namePt}pt; line-height: 1.15; overflow-wrap: anywhere; display: -webkit-box; -webkit-line-clamp: ${nameLines}; -webkit-box-orient: vertical; overflow: hidden; }
.brand { font-size: ${brandPt}pt; line-height: 1.1; font-weight: 600; text-transform: uppercase; letter-spacing: 0.04em; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
`.trim();
  const title = escapeLabelText(cleanText(input.title, 80) || "Labels");
  const html = `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${title}</title><style>${css}</style></head><body>${pages.join("")}</body></html>`;
  const points = labelSizePoints(sizeId);
  return {
    ok: true,
    html,
    sizeId,
    widthPt: points.width,
    heightPt: points.height,
    count: pages.length,
    rejected,
  };
}
