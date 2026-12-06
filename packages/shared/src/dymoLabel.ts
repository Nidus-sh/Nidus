import { encode } from "uqr";
import {
  LABEL_COPIES_MAX,
  LABEL_QR_ECC,
  LABEL_SHEET_MAX,
  LABEL_SIZES,
  LABEL_NAME_LINE_HEIGHT,
  fitPairName,
  fitStandardName,
  isPairedLabelSize,
  isSafeLabelPayload,
  labelLayout,
  labelPageInches,
  labelText,
  labelsPerPage,
  type LabelContent,
  type LabelSizeId,
} from "./labelPrint";

/**
 * Direct printing through DYMO Connect's local web service.
 *
 * The browser cannot choose a printer or its paper, but DYMO Connect (and the
 * older DYMO Label Software) runs a web service on the user's own machine that
 * prints a label file straight to a named LabelWriter. Nidus sends it a DLS
 * label file (`DieCutLabel`, version 8) for the right paper, holding one image
 * of the whole printed page. The image is drawn from `dymoPagePlans`, which
 * uses the same layout and name fitting as the HTML sheet, so a direct print
 * matches the browser print.
 */

/** LabelWriter print head resolution the page image is drawn at. */
export const DYMO_DPI = 300;
const TWIPS_PER_INCH = 1440;

type DymoPaper = {
  /** DLS paper id, as DYMO's own label library lists it. */
  id: string;
  /** Driver paper name, exactly as the DYMO LabelWriter driver lists it. */
  paperName: string;
  /**
   * DYMO's default orientation for the paper. Portrait: the label's x axis
   * runs across the print head. Landscape: it runs along the feed.
   */
  orientation: "Portrait" | "Landscape";
  /** The die-cut outline, copied from DYMO's paper definition (portrait twips). */
  drawCommands: string;
};

const roundRect = (width: number, height: number, r: number, x = 0) =>
  `<RoundRectangle X="${x}" Y="0" Width="${width}" Height="${height}" Rx="${r}" Ry="${r}" />`;

/**
 * Ids, outlines and default orientations come from the DieCutLabel and Paper
 * definitions inside DYMO Connect's DYMO.LabelAPI.dll (1.6.4); paper names
 * match the LabelWriter driver's PPD. Earlier ids for 30334, 30347 and 30333
 * were guesses DYMO does not know, and 30333 printed its pair rotated across
 * both labels.
 */
export const DYMO_PAPERS: Record<LabelSizeId, DymoPaper> = {
  "30334": {
    id: "Small30334",
    paperName: "30334 2-1/4 in x 1-1/4 in",
    orientation: "Portrait",
    drawCommands: roundRect(3240, 1800, 270),
  },
  "30336": {
    id: "Small30336",
    paperName: "30336 1 in x 2-1/8 in",
    orientation: "Landscape",
    drawCommands: roundRect(1440, 3060, 180),
  },
  "30252": {
    id: "Address",
    paperName: "30252 Address",
    orientation: "Landscape",
    drawCommands: roundRect(1581, 5040, 270),
  },
  "30347": {
    id: "Small30347",
    paperName: "30347 1 in x 1-1/2 in",
    orientation: "Landscape",
    drawCommands: roundRect(1440, 2160, 180),
  },
  // Two 1/2" x 1" labels side by side across the head. In Landscape each
  // label reads along the feed, so the pair is drawn one above the other.
  "30333": {
    id: "Small30333",
    paperName: "30333 1/2 in x 1 in (2 up)",
    orientation: "Landscape",
    drawCommands: `<Path>${roundRect(720, 1440, 180)}${roundRect(720, 1440, 180, 720)}</Path>`,
  },
};

/**
 * The page a direct DYMO print draws, in inches, in the label file's own
 * orientation. One-across stock is the label. 2-up stock in Landscape is one
 * label wide (along the feed) and `across` labels tall (across the head), so
 * each label is drawn unrotated and stacked, unlike the browser sheet, which
 * prints the driver's portrait page with rotated columns.
 */
export function dymoPageInches(sizeId: LabelSizeId) {
  const size = LABEL_SIZES[sizeId];
  const across = labelsPerPage(sizeId);
  if (across > 1 && DYMO_PAPERS[sizeId].orientation === "Landscape") {
    return { widthIn: size.widthIn, heightIn: size.heightIn * across };
  }
  return labelPageInches(sizeId);
}

export type DymoQrOp = {
  kind: "qr";
  /** Top-left of the code in dots, quiet zone included. */
  x: number;
  y: number;
  /** Whole dots per module, so every module prints the same width. */
  module: number;
  /** Rows of modules, quiet zone included; true is dark. */
  matrix: boolean[][];
};

export type DymoTextOp = {
  kind: "text";
  /** Text box in dots; lines are centred vertically in it. */
  x: number;
  y: number;
  width: number;
  height: number;
  fontPx: number;
  lineHeightPx: number;
  lines: string[];
  align: "left" | "center";
};

export type DymoLabelPlan = {
  /** One label laid out landscape (QR left), in dots. */
  width: number;
  height: number;
  ops: Array<DymoQrOp | DymoTextOp>;
};

export type DymoPagePlan = {
  /** The printed page in dots (dymoPageInches). */
  width: number;
  height: number;
  /**
   * Labels on the page, drawn at (x, y). `rotate: -90` (portrait 2-up only)
   * turns a landscape label a quarter turn into a column, the same transform
   * the HTML sheet uses. Landscape 2-up stock (30333) stacks labels unrotated.
   */
  slots: Array<{ x: number; y: number; rotate: 0 | -90; label: DymoLabelPlan }>;
  /** Identical copies of this page to print. */
  copies: number;
};

export type DymoPlanResult =
  | { ok: true; pages: DymoPagePlan[]; labelCount: number; rejected: string[] }
  | { ok: false; error: string; rejected: string[] };

const dots = (inches: number) => inches * DYMO_DPI;
const ptToDots = (pt: number) => (pt / 72) * DYMO_DPI;

function qrOp(payload: string, box: { x: number; y: number; size: number }, border: number): DymoQrOp {
  const qr = encode(payload, { ecc: LABEL_QR_ECC, border });
  const module = Math.max(1, Math.floor(box.size / qr.size));
  const drawn = module * qr.size;
  return {
    kind: "qr",
    x: Math.round(box.x + (box.size - drawn) / 2),
    y: Math.round(box.y + (box.size - drawn) / 2),
    module,
    matrix: qr.data,
  };
}

function textOp(
  lines: string[],
  pt: number,
  box: { x: number; y: number; width: number; height: number },
  align: DymoTextOp["align"] = "left",
): DymoTextOp {
  const fontPx = ptToDots(pt);
  return { kind: "text", ...box, fontPx, lineHeightPx: fontPx * LABEL_NAME_LINE_HEIGHT, lines, align };
}

/** One-across stock: QR on the left, the name on the right. */
function standardLabelPlan(label: LabelContent, sizeId: LabelSizeId): DymoLabelPlan {
  const size = LABEL_SIZES[sizeId];
  const layout = labelLayout(sizeId);
  const width = dots(size.widthIn);
  const height = dots(size.heightIn);
  const qrSize = dots(layout.qrIn);
  const fit = fitStandardName(labelText(label), sizeId);
  return {
    width,
    height,
    ops: [
      qrOp(label.payload, { x: dots(layout.pad), y: (height - qrSize) / 2, size: qrSize }, layout.qrBorder),
      textOp(fit.lines, fit.pt, {
        x: dots(layout.pad + layout.qrIn + layout.gap),
        y: dots(layout.pad),
        width: dots(layout.textWidthIn),
        height: height - dots(layout.pad * 2),
      }),
    ],
  };
}

/** Paired stock, label 1: the QR alone, centred. */
function pairQrLabelPlan(label: LabelContent, sizeId: LabelSizeId): DymoLabelPlan {
  const size = LABEL_SIZES[sizeId];
  const layout = labelLayout(sizeId);
  const width = dots(size.widthIn);
  const height = dots(size.heightIn);
  const qrSize = dots(layout.qrIn);
  return {
    width,
    height,
    ops: [qrOp(label.payload, { x: (width - qrSize) / 2, y: (height - qrSize) / 2, size: qrSize }, layout.qrBorder)],
  };
}

/** Paired stock, label 2: the name alone. */
function pairNameLabelPlan(label: LabelContent, sizeId: LabelSizeId): DymoLabelPlan {
  const size = LABEL_SIZES[sizeId];
  const layout = labelLayout(sizeId);
  const width = dots(size.widthIn);
  const height = dots(size.heightIn);
  const fit = fitPairName(labelText(label), sizeId);
  const pad = dots(layout.pad);
  const end = dots(layout.textEndPad);
  return {
    width,
    height,
    ops: [textOp(fit.lines, fit.pt, { x: end, y: pad, width: width - end * 2, height: height - pad * 2 }, "center")],
  };
}

function clampCopies(copies: number | undefined) {
  if (copies === undefined || !Number.isFinite(copies)) {
    return 1;
  }
  return Math.min(LABEL_COPIES_MAX, Math.max(1, Math.floor(copies)));
}

/**
 * The pages a direct DYMO print sends, with the same validation, copies and
 * limits as `buildLabelSheet`. One-across and paired stock send one page per
 * item with a copy count; other 2-up stock fills its columns like the sheet.
 */
export function dymoPagePlans(input: { labels: LabelContent[]; sizeId: LabelSizeId; copies?: number }): DymoPlanResult {
  const { sizeId } = input;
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
  const size = LABEL_SIZES[sizeId];
  const page = dymoPageInches(sizeId);
  const across = labelsPerPage(sizeId);
  const pageWidth = dots(page.widthIn);
  const pageHeight = dots(page.heightIn);
  const stacked = DYMO_PAPERS[sizeId].orientation === "Landscape";
  // Landscape 2-up: labels one above the other, unrotated. Portrait 2-up: a
  // landscape label turned into a portrait column, as the HTML sheet does.
  const column = (index: number, label: DymoLabelPlan) =>
    stacked
      ? { x: 0, y: dots(size.heightIn) * index, rotate: 0 as const, label }
      : { x: dots(size.heightIn) * index, y: dots(size.widthIn), rotate: -90 as const, label };
  const pages: DymoPagePlan[] = [];
  if (across === 1) {
    for (const label of valid) {
      pages.push({
        width: pageWidth,
        height: pageHeight,
        slots: [{ x: 0, y: 0, rotate: 0, label: standardLabelPlan(label, sizeId) }],
        copies,
      });
    }
    return { ok: true, pages, labelCount: valid.length * copies, rejected };
  }
  if (isPairedLabelSize(sizeId)) {
    for (const label of valid) {
      pages.push({
        width: pageWidth,
        height: pageHeight,
        slots: [column(0, pairQrLabelPlan(label, sizeId)), column(1, pairNameLabelPlan(label, sizeId))],
        copies,
      });
    }
    return { ok: true, pages, labelCount: valid.length * copies * across, rejected };
  }
  const labels = valid.flatMap((label) => Array.from({ length: copies }, () => standardLabelPlan(label, sizeId)));
  for (let i = 0; i < labels.length; i += across) {
    pages.push({
      width: pageWidth,
      height: pageHeight,
      slots: labels.slice(i, i + across).map((label, slot) => column(slot, label)),
      copies: 1,
    });
  }
  return { ok: true, pages, labelCount: labels.length, rejected };
}

export function escapeXml(value: string) {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

const BASE64 = /^[A-Za-z0-9+/]+={0,2}$/;

/**
 * DLS label file for one printed page: the right DYMO paper, with the page
 * image filling it. Bounds use the page's own size, so the image is placed
 * 1:1 and its whole-dot QR modules are not resampled.
 */
export function dymoLabelXml(sizeId: LabelSizeId, pngBase64: string) {
  if (!BASE64.test(pngBase64)) {
    throw new Error("Label image is not base64.");
  }
  const paper = DYMO_PAPERS[sizeId];
  const page = dymoPageInches(sizeId);
  const pageW = Math.round(page.widthIn * TWIPS_PER_INCH);
  const pageH = Math.round(page.heightIn * TWIPS_PER_INCH);
  // DrawCommands give the die-cut outline in portrait; Bounds are in the
  // label's own orientation.
  return `<?xml version="1.0" encoding="utf-8"?>
<DieCutLabel Version="8.0" Units="twips">
  <PaperOrientation>${paper.orientation}</PaperOrientation>
  <Id>${escapeXml(paper.id)}</Id>
  <PaperName>${escapeXml(paper.paperName)}</PaperName>
  <DrawCommands>
    ${paper.drawCommands}
  </DrawCommands>
  <ObjectInfo>
    <ImageObject>
      <Name>LABEL</Name>
      <ForeColor Alpha="255" Red="0" Green="0" Blue="0" />
      <BackColor Alpha="0" Red="255" Green="255" Blue="255" />
      <LinkedObjectName></LinkedObjectName>
      <Rotation>Rotation0</Rotation>
      <IsMirrored>False</IsMirrored>
      <IsVariable>False</IsVariable>
      <Image>${pngBase64}</Image>
      <ScaleMode>Uniform</ScaleMode>
      <BorderWidth>0</BorderWidth>
      <BorderColor Alpha="255" Red="0" Green="0" Blue="0" />
      <HorizontalAlignment>Center</HorizontalAlignment>
      <VerticalAlignment>Center</VerticalAlignment>
    </ImageObject>
    <Bounds X="0" Y="0" Width="${pageW}" Height="${pageH}" />
  </ObjectInfo>
</DieCutLabel>`;
}

export type DymoTwinTurboRoll = "Auto" | "Left" | "Right";

/** LabelWriter print settings: copies, job title, graphics quality, and the Twin Turbo roll. */
export function dymoPrintParamsXml(params: { copies: number; jobTitle?: string; roll?: DymoTwinTurboRoll }) {
  const copies = Math.min(LABEL_COPIES_MAX, Math.max(1, Math.floor(params.copies)));
  const title = (params.jobTitle ?? "").replace(/[\u0000-\u001F\u007F]/g, " ").trim().slice(0, 80);
  return [
    "<LabelWriterPrintParams>",
    `<Copies>${copies}</Copies>`,
    title ? `<JobTitle>${escapeXml(title)}</JobTitle>` : "",
    "<PrintQuality>BarcodeAndGraphics</PrintQuality>",
    params.roll && params.roll !== "Auto" ? `<TwinTurboRoll>${params.roll}</TwinTurboRoll>` : "",
    "</LabelWriterPrintParams>",
  ].join("");
}

export type DymoPrinter = {
  name: string;
  modelName: string;
  isConnected: boolean;
  isLocal: boolean;
  isTwinTurbo: boolean;
};

function unescapeXml(value: string) {
  return value
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, "&");
}

function childText(block: string, tag: string) {
  const match = new RegExp(`<${tag}>([\\s\\S]*?)</${tag}>`).exec(block);
  return match ? unescapeXml(match[1] ?? "").trim() : "";
}

/**
 * LabelWriter printers from the web service's GetPrinters XML. Tape and
 * other printer types are left out: they cannot print die-cut labels.
 */
export function parseDymoPrinters(xml: string): DymoPrinter[] {
  const printers: DymoPrinter[] = [];
  for (const match of xml.matchAll(/<LabelWriterPrinter>([\s\S]*?)<\/LabelWriterPrinter>/g)) {
    const block = match[1] ?? "";
    const name = childText(block, "Name");
    if (!name || name.length > 200) {
      continue;
    }
    printers.push({
      name,
      modelName: childText(block, "ModelName"),
      isConnected: childText(block, "IsConnected") === "True",
      isLocal: childText(block, "IsLocal") === "True",
      isTwinTurbo: childText(block, "IsTwinTurbo") === "True",
    });
  }
  return printers;
}
