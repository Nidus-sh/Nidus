import { encode, renderSVG } from "uqr";

/**
 * Dymo LabelWriter stock the label printer supports. `widthIn`/`heightIn`
 * are one label as laid out (long edge horizontal, QR on the left);
 * `nominal` is how Dymo lists the size on the box.
 *
 * Most stock is one label across the roll, so the printed page is the label.
 * 30333 is "2-up": two 1/2" x 1" labels sit side by side across the roll and
 * the Dymo driver's 30333 paper size is the 1" x 1" pair. For that stock the
 * page holds `across` labels in portrait columns, each rotated to read
 * landscape once peeled off. 30333 is also `paired`: each page is one item,
 * a QR-only label next to a name label.
 */
export const LABEL_SIZE_IDS = ["30334", "30336", "30252", "30347", "30333"] as const;
export type LabelSizeId = (typeof LABEL_SIZE_IDS)[number];

export type LabelSize = {
  id: LabelSizeId;
  name: string;
  nominal: string;
  widthIn: number;
  heightIn: number;
  /** Labels side by side across the roll (one printed page). Default 1. */
  across?: number;
  /** Tiny stock: QR plus the code only, no brand line. */
  compact?: boolean;
  /**
   * 2-up stock printed as a pair per item: the first label is the QR alone,
   * the second is the name with the code under it. Copies print more pairs.
   */
  paired?: boolean;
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
  "30333": {
    id: "30333",
    name: "Dymo 30333 Extra small (2-up)",
    nominal: '1/2" x 1"',
    widthIn: 1,
    heightIn: 0.5,
    across: 2,
    compact: true,
    paired: true,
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

export function labelsPerPage(id: LabelSizeId) {
  return LABEL_SIZES[id].across ?? 1;
}

/** True when each page is one item's QR label plus its name label. */
export function isPairedLabelSize(id: LabelSizeId) {
  return LABEL_SIZES[id].paired === true;
}

/** Printed pages and physical labels for `items` labels at `copies` each. */
export function labelSheetCounts(id: LabelSizeId, items: number, copies: number) {
  const across = labelsPerPage(id);
  const total = Math.max(0, Math.floor(items)) * clampCopies(copies);
  if (isPairedLabelSize(id)) {
    return { pages: total, labels: total * across };
  }
  return { pages: Math.ceil(total / across), labels: total };
}

/**
 * The printed page in inches. One-across stock prints landscape at the label
 * size. 2-up stock prints the driver's portrait page: `across` label heights
 * wide (across the print head) by one label width tall (along the feed).
 */
export function labelPageInches(id: LabelSizeId) {
  const size = LABEL_SIZES[id];
  const across = labelsPerPage(id);
  if (across === 1) {
    return { widthIn: size.widthIn, heightIn: size.heightIn };
  }
  return { widthIn: round(size.heightIn * across), heightIn: size.widthIn };
}

/** Page size in PostScript points (1/72 in), as expo-print expects. */
export function labelSizePoints(id: LabelSizeId) {
  const page = labelPageInches(id);
  return {
    width: Math.round(page.widthIn * POINTS_PER_INCH),
    height: Math.round(page.heightIn * POINTS_PER_INCH),
  };
}

/** QR settings shared by every label size. */
export const LABEL_QR_ECC = "M" as const;
export const LABEL_QR_BORDER = 1;
/** Tiny labels get a wider built-in quiet zone; the label edge is right there. */
export const COMPACT_LABEL_QR_BORDER = 2;

/** Label layout geometry in inches; exported so tests can check QR module size. */
export function labelLayout(id: LabelSizeId) {
  const size = LABEL_SIZES[id];
  const compact = size.compact === true;
  // Compact stock keeps a slightly wider pad so a 2-up registration drift
  // between the two columns does not clip the QR.
  const pad = compact ? 0.035 : 0.06;
  const gap = compact ? 0.04 : 0.07;
  const qrIn = round(Math.min(size.heightIn - pad * 2, size.widthIn * 0.45));
  const textWidthIn = round(size.widthIn - qrIn - gap - pad * 2);
  return {
    pad,
    gap,
    qrIn,
    textWidthIn,
    qrBorder: compact ? COMPACT_LABEL_QR_BORDER : LABEL_QR_BORDER,
    compact,
  };
}

/** QR modules (including the quiet-zone border) across the code. */
export function labelQrModules(payload: string, border = LABEL_QR_BORDER) {
  return encode(payload, { ecc: LABEL_QR_ECC, border }).size;
}

/** Only these characters are encoded into a QR label. */
export const SAFE_LABEL_PAYLOAD = /^[A-Za-z0-9:._/-]{1,80}$/;

export function isSafeLabelPayload(payload: unknown): payload is string {
  return typeof payload === "string" && SAFE_LABEL_PAYLOAD.test(payload);
}

/** QR code SVG for a safe payload, or null when the payload is rejected. */
export function labelQrSvg(payload: string, border = LABEL_QR_BORDER): string | null {
  if (!isSafeLabelPayload(payload)) {
    return null;
  }
  return renderSVG(payload, { ecc: LABEL_QR_ECC, border });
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
      /** Physical labels printed, copies included (two per item on paired stock). */
      count: number;
      /** Printed pages; fewer than `count` on 2-up stock, one per item copy on paired stock. */
      pageCount: number;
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
 * Build a self-contained HTML document with one page per label (or per
 * pair on 2-up stock). The `@page` rule sets the exact page size with no
 * margin, so browsers and expo-print produce a page that matches the Dymo
 * driver's paper size.
 */
export function buildLabelSheet(input: LabelSheetInput): LabelSheet {
  const sizeId = input.sizeId && isLabelSizeId(input.sizeId) ? input.sizeId : DEFAULT_LABEL_SIZE_ID;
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

  const layout = labelLayout(sizeId);
  const brand = cleanText(input.brand, 60);
  const across = labelsPerPage(sizeId);
  const paired = isPairedLabelSize(sizeId);
  const labels: string[] = [];
  for (const label of valid) {
    // Paired stock: one item is a QR label then a name label, always together.
    const html = paired
      ? [pairQrLabelHtml(label, layout), pairNameLabelHtml(label, sizeId)]
      : [layout.compact ? compactLabelHtml(label, layout) : standardLabelHtml(label, brand)];
    for (let i = 0; i < copies; i += 1) {
      labels.push(...html);
    }
  }

  const pages: string[] = [];
  if (across === 1) {
    pages.push(...labels);
  } else {
    // 2-up stock: fill the columns left to right; a trailing empty column
    // stays blank.
    for (let i = 0; i < labels.length; i += across) {
      const slots = Array.from({ length: across }, (_, slot) => `<div class="slot">${labels[i + slot] ?? ""}</div>`);
      pages.push(`<div class="page">${slots.join("")}</div>`);
    }
  }

  const css = across === 1 ? standardCss(sizeId) : multiAcrossCss(sizeId);

  const title = escapeLabelText(cleanText(input.title, 80) || "Labels");
  const html = `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${title}</title><style>${css}</style></head><body>${pages.join("")}</body></html>`;
  const points = labelSizePoints(sizeId);
  return {
    ok: true,
    html,
    sizeId,
    widthPt: points.width,
    heightPt: points.height,
    count: labels.length,
    pageCount: pages.length,
    rejected,
  };
}

type Layout = ReturnType<typeof labelLayout>;

function standardLabelHtml(label: LabelContent, brand: string) {
  const svg = labelQrSvg(label.payload) ?? "";
  const code = cleanText(label.code ?? label.payload, 80) || label.payload;
  const name = cleanText(label.name, 120);
  return [
    '<section class="label">',
    `<div class="qr">${svg}</div>`,
    '<div class="text">',
    `<div class="code">${escapeLabelText(code)}</div>`,
    name ? `<div class="name">${escapeLabelText(name)}</div>` : "",
    brand ? `<div class="brand">${escapeLabelText(brand)}</div>` : "",
    "</div>",
    "</section>",
  ].join("");
}

/** Approximate advance of a monospace glyph, in em. */
const MONO_ADVANCE_EM = 0.62;
export const COMPACT_CODE_MAX_PT = 8;
export const COMPACT_CODE_MIN_PT = 4.5;
export const COMPACT_CODE_LINES = 3;

/**
 * Code font size on compact stock: the largest size (up to 8 pt) that fits
 * the code on one line, else on two, never below 4.5 pt. Past that the code
 * is clamped to three lines with an ellipsis; the QR still holds all of it.
 */
export function compactCodePt(code: string, textWidthIn: number) {
  const widthPt = textWidthIn * POINTS_PER_INCH;
  const length = Math.max(1, code.length);
  const fit = (chars: number) => widthPt / (MONO_ADVANCE_EM * chars);
  const oneLine = fit(length);
  const pt = oneLine >= 5.5 ? oneLine : fit(Math.ceil(length / 2));
  return round(Math.max(COMPACT_CODE_MIN_PT, Math.min(COMPACT_CODE_MAX_PT, pt)));
}

function compactLabelHtml(label: LabelContent, layout: Layout) {
  const svg = labelQrSvg(label.payload, layout.qrBorder) ?? "";
  const code = cleanText(label.code ?? label.payload, 80) || label.payload;
  const name = cleanText(label.name, 60);
  const codePt = compactCodePt(code, layout.textWidthIn);
  return [
    '<section class="label">',
    `<div class="qr">${svg}</div>`,
    '<div class="text">',
    `<div class="code" style="font-size:${codePt}pt">${escapeLabelText(code)}</div>`,
    name ? `<div class="name">${escapeLabelText(name)}</div>` : "",
    "</div>",
    "</section>",
  ].join("");
}

/** Approximate advance of a semibold sans glyph, in em (Helvetica / Arial). */
const SANS_ADVANCE_EM = 0.58;
const PAIR_NAME_LINE_HEIGHT = 1.08;
export const PAIR_NAME_MAX_PT = 11;
export const PAIR_NAME_MIN_PT = 5.5;
export const PAIR_NAME_LINES = 3;
export const PAIR_CODE_MAX_PT = 6.5;
export const PAIR_CODE_MIN_PT = 4.5;
const PAIR_TEXT_GAP_PT = 1.5;

/** Greedy word wrap by estimated glyph count; long words break anywhere. */
export function wrapLabelText(text: string, charsPerLine: number) {
  const max = Math.max(1, Math.floor(charsPerLine));
  const lines: string[] = [];
  let line = "";
  for (const word of text.split(" ").filter(Boolean)) {
    let rest = word;
    while (rest.length > 0) {
      const joined = line ? `${line} ${rest}` : rest;
      if (joined.length <= max) {
        line = joined;
        rest = "";
      } else if (line) {
        lines.push(line);
        line = "";
      } else {
        lines.push(rest.slice(0, max));
        rest = rest.slice(max);
      }
    }
  }
  if (line) lines.push(line);
  return lines;
}

/** Text box of one name label on paired stock, in points. */
export function pairTextBoxPt(id: LabelSizeId) {
  const size = LABEL_SIZES[id];
  const { pad } = labelLayout(id);
  return {
    widthPt: round((size.widthIn - pad * 2) * POINTS_PER_INCH),
    heightPt: round((size.heightIn - pad * 2) * POINTS_PER_INCH),
  };
}

/**
 * Fit the name label on paired stock: the code on one line (monospace, up to
 * 6.5 pt) under the name, and the name at the largest size (5.5 to 11 pt)
 * that wraps into at most 3 lines in the space left. A name too long even at
 * 5.5 pt is cut to 3 lines with an ellipsis.
 */
export function fitPairName(name: string, code: string, id: LabelSizeId) {
  const box = pairTextBoxPt(id);
  const codeFit = box.widthPt / (MONO_ADVANCE_EM * Math.max(1, code.length));
  const codePt = round(Math.max(PAIR_CODE_MIN_PT, Math.min(PAIR_CODE_MAX_PT, codeFit)));
  if (!name) {
    // No name: the code alone, as large as fits on up to two lines.
    const oneLine = box.widthPt / (MONO_ADVANCE_EM * Math.max(1, code.length));
    const twoLines = box.widthPt / (MONO_ADVANCE_EM * Math.ceil(Math.max(1, code.length) / 2));
    const pt = oneLine >= 7 ? oneLine : twoLines;
    return { namePt: 0, nameLines: [] as string[], name: "", codePt: round(Math.max(PAIR_CODE_MIN_PT, Math.min(12, pt))), truncated: false };
  }
  const nameHeightPt = box.heightPt - codePt * 1.05 - PAIR_TEXT_GAP_PT;
  const charsAt = (pt: number) => box.widthPt / (SANS_ADVANCE_EM * pt);
  for (let pt = PAIR_NAME_MAX_PT; pt >= PAIR_NAME_MIN_PT; pt = round(pt - 0.25)) {
    const lines = wrapLabelText(name, charsAt(pt));
    if (lines.length <= PAIR_NAME_LINES && lines.length * pt * PAIR_NAME_LINE_HEIGHT <= nameHeightPt) {
      return { namePt: pt, nameLines: lines, name, codePt, truncated: false };
    }
  }
  const pt = PAIR_NAME_MIN_PT;
  const lines = wrapLabelText(name, charsAt(pt)).slice(0, PAIR_NAME_LINES);
  const last = lines[lines.length - 1] ?? "";
  const room = Math.max(1, Math.floor(charsAt(pt)) - 1);
  lines[lines.length - 1] = `${last.slice(0, room).trimEnd()}…`;
  return { namePt: pt, nameLines: lines, name: lines.join(" "), codePt, truncated: true };
}

/** Paired stock, label 1: the QR alone, centred, as tall as the label allows. */
function pairQrLabelHtml(label: LabelContent, layout: Layout) {
  const svg = labelQrSvg(label.payload, layout.qrBorder) ?? "";
  return `<section class="label pair-qr" data-kind="qr"><div class="qr">${svg}</div></section>`;
}

/** Paired stock, label 2: the name in large type with the code under it. */
function pairNameLabelHtml(label: LabelContent, id: LabelSizeId) {
  const code = cleanText(label.code ?? label.payload, 80) || label.payload;
  const fit = fitPairName(cleanText(label.name, 120), code, id);
  return [
    '<section class="label pair-name" data-kind="name">',
    '<div class="text">',
    fit.name ? `<div class="pair-title" style="font-size:${fit.namePt}pt">${escapeLabelText(fit.name)}</div>` : "",
    `<div class="pair-code" style="font-size:${fit.codePt}pt">${escapeLabelText(code)}</div>`,
    "</div>",
    "</section>",
  ].join("");
}

const BASE_CSS = `
* { box-sizing: border-box; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
html, body { margin: 0; padding: 0; background: #fff; }
body { font-family: -apple-system, "Helvetica Neue", Helvetica, Arial, sans-serif; color: #000; }
.qr svg { display: block; width: 100%; height: 100%; }
.text { flex: 1 1 auto; min-width: 0; max-height: 100%; display: flex; flex-direction: column; justify-content: center; gap: 1pt; overflow: hidden; }
.code { font-family: "SF Mono", Menlo, Consolas, "Liberation Mono", monospace; font-weight: 700; line-height: 1.05; overflow-wrap: anywhere; word-break: break-all; display: -webkit-box; -webkit-box-orient: vertical; overflow: hidden; }
`.trim();

function standardCss(sizeId: LabelSizeId) {
  const size = LABEL_SIZES[sizeId];
  const { pad, gap, qrIn, textWidthIn } = labelLayout(sizeId);
  const textWidthPt = textWidthIn * POINTS_PER_INCH;
  const heightPt = size.heightIn * POINTS_PER_INCH;
  const codePt = round(Math.min(heightPt * 0.16, textWidthPt / 5.5));
  const namePt = round(Math.max(5.5, Math.min(heightPt * 0.1, codePt * 0.7)));
  const brandPt = round(Math.max(5, Math.min(heightPt * 0.075, namePt * 0.85)));
  const nameLines = size.heightIn >= 1.1 ? 3 : 2;
  const w = `${size.widthIn}in`;
  const h = `${size.heightIn}in`;
  return `
@page { size: ${w} ${h}; margin: 0; }
${BASE_CSS}
.label { width: ${w}; height: ${h}; padding: ${pad}in; display: flex; align-items: center; gap: ${gap}in; overflow: hidden; break-after: page; page-break-after: always; }
.label:last-child { break-after: auto; page-break-after: auto; }
.qr { flex: 0 0 ${qrIn}in; width: ${qrIn}in; height: ${qrIn}in; }
.code { font-size: ${codePt}pt; -webkit-line-clamp: 2; }
.name { font-size: ${namePt}pt; line-height: 1.15; overflow-wrap: anywhere; display: -webkit-box; -webkit-line-clamp: ${nameLines}; -webkit-box-orient: vertical; overflow: hidden; }
.brand { font-size: ${brandPt}pt; line-height: 1.1; font-weight: 600; text-transform: uppercase; letter-spacing: 0.04em; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
`.trim();
}

/**
 * 2-up page: portrait columns, one label per column. Each label is laid out
 * landscape (QR left, code right) and rotated a quarter turn into its column,
 * so it reads normally once peeled off and turned.
 */
function multiAcrossCss(sizeId: LabelSizeId) {
  const size = LABEL_SIZES[sizeId];
  const page = labelPageInches(sizeId);
  const { pad, gap, qrIn } = labelLayout(sizeId);
  const w = `${size.widthIn}in`;
  const h = `${size.heightIn}in`;
  return `
@page { size: ${page.widthIn}in ${page.heightIn}in; margin: 0; }
${BASE_CSS}
.page { width: ${page.widthIn}in; height: ${page.heightIn}in; display: flex; overflow: hidden; break-after: page; page-break-after: always; }
.page:last-child { break-after: auto; page-break-after: auto; }
.slot { position: relative; flex: 0 0 ${size.heightIn}in; width: ${size.heightIn}in; height: ${size.widthIn}in; overflow: hidden; }
.label { position: absolute; left: 0; top: 0; width: ${w}; height: ${h}; padding: ${pad}in; display: flex; align-items: center; gap: ${gap}in; overflow: hidden; transform-origin: 0 0; transform: translateY(${size.widthIn}in) rotate(-90deg); }
.qr { flex: 0 0 ${qrIn}in; width: ${qrIn}in; height: ${qrIn}in; }
.code { -webkit-line-clamp: ${COMPACT_CODE_LINES}; }
.name { font-size: 5pt; line-height: 1.1; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.pair-qr { justify-content: center; }
.pair-name .text { width: 100%; gap: ${PAIR_TEXT_GAP_PT}pt; }
.pair-title { font-weight: 600; line-height: ${PAIR_NAME_LINE_HEIGHT}; overflow-wrap: anywhere; display: -webkit-box; -webkit-line-clamp: ${PAIR_NAME_LINES}; -webkit-box-orient: vertical; overflow: hidden; }
.pair-code { font-family: "SF Mono", Menlo, Consolas, "Liberation Mono", monospace; font-weight: 700; line-height: 1.05; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.pair-name .text > .pair-code:only-child { white-space: normal; overflow-wrap: anywhere; word-break: break-all; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; }
`.trim();
}
