/**
 * A small native XLSX writer (#71): one worksheet, a bold frozen header row
 * with a filter, sized columns, text cells, and real numbers where a column
 * holds amounts or counts. No dependency: the workbook parts are plain XML in
 * an uncompressed (stored) ZIP, which Excel, Numbers, LibreOffice and Google
 * Sheets all open.
 *
 * Text goes in as inline strings, never formulas, so a cell such as
 * `=HYPERLINK(...)` opens as the text it is. CSV needs `neutralizeFormula`
 * for that; XLSX does not.
 */

export const XLSX_CONTENT_TYPE = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

/** Excel's limit for one cell's text. */
const CELL_TEXT_MAX = 32_767;
const PLAIN_NUMBER = /^-?\d{1,15}(\.\d+)?$/;
// Characters XML 1.0 does not allow, which Excel refuses to open.
// eslint-disable-next-line no-control-regex
const INVALID_XML = /[\u0000-\u0008\u000B\u000C\u000E-\u001F￾￿]/g;

export type XlsxSheet = {
  name: string;
  headers: readonly string[];
  rows: readonly (readonly string[])[];
  /** Zero-based columns written as numbers when the cell is a plain number. */
  numericColumns?: ReadonlySet<number>;
};

/** `A`, `Z`, `AA`, ... for a zero-based column. */
export function columnLetter(index: number) {
  let n = index + 1;
  let out = "";
  while (n > 0) {
    const rem = (n - 1) % 26;
    out = String.fromCharCode(65 + rem) + out;
    n = Math.floor((n - 1) / 26);
  }
  return out;
}

/** A worksheet name Excel accepts: 1-31 characters, none of `[]:*?/\`. */
export function sheetName(value: string) {
  const clean = value.replace(/[[\]:*?/\\]/g, " ").replace(/^'+|'+$/g, "").trim().slice(0, 31);
  return clean || "Sheet1";
}

export function xmlText(value: string) {
  return value
    .replace(INVALID_XML, "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function textCell(ref: string, value: string, style = 0) {
  const text = xmlText(value.length > CELL_TEXT_MAX ? value.slice(0, CELL_TEXT_MAX) : value);
  return `<c r="${ref}" t="inlineStr"${style ? ` s="${style}"` : ""}><is><t xml:space="preserve">${text}</t></is></c>`;
}

function sheetXml(sheet: XlsxSheet) {
  const width = sheet.headers.length;
  const widths = sheet.headers.map((header) => header.length);
  const sample = Math.min(sheet.rows.length, 500);
  for (let r = 0; r < sample; r += 1) {
    const row = sheet.rows[r]!;
    for (let c = 0; c < width; c += 1) {
      widths[c] = Math.max(widths[c] ?? 0, Math.min((row[c] ?? "").length, 60));
    }
  }
  const lastCol = columnLetter(Math.max(width - 1, 0));
  const lastRow = sheet.rows.length + 1;
  const parts: string[] = [
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
    '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">',
    `<dimension ref="A1:${lastCol}${lastRow}"/>`,
    '<sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>',
    '<sheetFormatPr defaultRowHeight="15"/>',
  ];
  if (width > 0) {
    parts.push("<cols>");
    widths.forEach((chars, index) => {
      const w = Math.min(Math.max(chars + 2, 8), 62);
      parts.push(`<col min="${index + 1}" max="${index + 1}" width="${w}" customWidth="1"/>`);
    });
    parts.push("</cols>");
  }
  parts.push("<sheetData>");
  parts.push(`<row r="1">${sheet.headers.map((header, c) => textCell(`${columnLetter(c)}1`, header, 1)).join("")}</row>`);
  sheet.rows.forEach((row, index) => {
    const r = index + 2;
    const cells: string[] = [];
    for (let c = 0; c < Math.max(width, row.length); c += 1) {
      const value = row[c] ?? "";
      if (value === "") continue;
      const ref = `${columnLetter(c)}${r}`;
      if (sheet.numericColumns?.has(c) && PLAIN_NUMBER.test(value)) {
        cells.push(`<c r="${ref}"><v>${Number(value)}</v></c>`);
      } else {
        cells.push(textCell(ref, value));
      }
    }
    parts.push(`<row r="${r}">${cells.join("")}</row>`);
  });
  parts.push("</sheetData>");
  if (width > 0) parts.push(`<autoFilter ref="A1:${lastCol}${lastRow}"/>`);
  parts.push('<pageMargins left="0.7" right="0.7" top="0.75" bottom="0.75" header="0.3" footer="0.3"/>');
  parts.push("</worksheet>");
  return parts.join("");
}

function contentTypes(sheets: number) {
  return (
  '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
  '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
  '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
  '<Default Extension="xml" ContentType="application/xml"/>' +
  '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>' +
  Array.from(
    { length: sheets },
    (_, i) =>
      `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`,
  ).join("") +
  '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>' +
  '<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/>' +
  '<Override PartName="/docProps/app.xml" ContentType="application/vnd.openxmlformats-officedocument.extended-properties+xml"/>' +
  "</Types>"
  );
}

const ROOT_RELS =
  '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
  '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
  '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>' +
  '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/>' +
  '<Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/extended-properties" Target="docProps/app.xml"/>' +
  "</Relationships>";

function workbookRels(sheets: number) {
  return (
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
    Array.from(
      { length: sheets },
      (_, i) =>
        `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`,
    ).join("") +
    `<Relationship Id="rId${sheets + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>` +
    "</Relationships>"
  );
}

const STYLES =
  '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
  '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
  '<fonts count="2"><font><sz val="11"/><name val="Calibri"/><family val="2"/></font>' +
  '<font><b/><sz val="11"/><name val="Calibri"/><family val="2"/></font></fonts>' +
  '<fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill>' +
  '<fill><patternFill patternType="solid"><fgColor rgb="FFF2F2F2"/><bgColor indexed="64"/></patternFill></fill></fills>' +
  '<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>' +
  '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>' +
  '<cellXfs count="2"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>' +
  '<xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1"/></cellXfs>' +
  '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>' +
  "</styleSheet>";

function workbookXml(sheets: Array<{ name: string; filterRef: string }>) {
  const entries = sheets.map((sheet, i) => `<sheet name="${xmlText(sheet.name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`);
  const filters = sheets.map((sheet, i) => {
    const quoted = `'${xmlText(sheet.name).replace(/'/g, "''")}'`;
    return `<definedName name="_xlnm._FilterDatabase" localSheetId="${i}" hidden="1">${quoted}!${sheet.filterRef}</definedName>`;
  });
  return (
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">' +
    `<sheets>${entries.join("")}</sheets>` +
    `<definedNames>${filters.join("")}</definedNames>` +
    "</workbook>"
  );
}

function coreXml(created: Date) {
  const stamp = created.toISOString().replace(/\.\d{3}Z$/, "Z");
  return (
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">' +
    "<dc:creator>Nidus</dc:creator>" +
    `<dcterms:created xsi:type="dcterms:W3CDTF">${stamp}</dcterms:created>` +
    `<dcterms:modified xsi:type="dcterms:W3CDTF">${stamp}</dcterms:modified>` +
    "</cp:coreProperties>"
  );
}

const APP_XML =
  '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
  '<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties"><Application>Nidus</Application></Properties>';

/** One worksheet as `.xlsx` bytes. */
export function toXlsx(sheet: XlsxSheet, created = new Date()): Uint8Array {
  return toXlsxWorkbook([sheet], created);
}

/** Several worksheets in one `.xlsx`, in order. Sheet names are made unique. */
export function toXlsxWorkbook(sheets: readonly XlsxSheet[], created = new Date()): Uint8Array {
  const encoder = new TextEncoder();
  const used = new Set<string>();
  const named = sheets.map((sheet) => {
    let name = sheetName(sheet.name);
    for (let n = 2; used.has(name.toLowerCase()); n += 1) {
      name = `${sheetName(sheet.name).slice(0, 26)} (${n})`;
    }
    used.add(name.toLowerCase());
    return { ...sheet, name };
  });
  const workbook = workbookXml(
    named.map((sheet) => ({
      name: sheet.name,
      filterRef: `$A$1:$${columnLetter(Math.max(sheet.headers.length - 1, 0))}$${sheet.rows.length + 1}`,
    })),
  );
  return zipStored(
    [
      ["[Content_Types].xml", contentTypes(named.length)],
      ["_rels/.rels", ROOT_RELS],
      ["docProps/core.xml", coreXml(created)],
      ["docProps/app.xml", APP_XML],
      ["xl/workbook.xml", workbook],
      ["xl/_rels/workbook.xml.rels", workbookRels(named.length)],
      ["xl/styles.xml", STYLES],
      ...named.map((sheet, i) => [`xl/worksheets/sheet${i + 1}.xml`, sheetXml(sheet)]),
    ].map(([path, text]) => ({ path: path!, data: encoder.encode(text!) })),
    created,
  );
}

/* ------------------------------------- zip ------------------------------------ */

let crcTable: Uint32Array | null = null;

export function crc32(data: Uint8Array) {
  if (!crcTable) {
    crcTable = new Uint32Array(256);
    for (let n = 0; n < 256; n += 1) {
      let c = n;
      for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      crcTable[n] = c >>> 0;
    }
  }
  let crc = 0xffffffff;
  for (let i = 0; i < data.length; i += 1) crc = crcTable[(crc ^ data[i]!) & 0xff]! ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

function dosTime(date: Date) {
  const time = (date.getUTCHours() << 11) | (date.getUTCMinutes() << 5) | Math.floor(date.getUTCSeconds() / 2);
  const day = ((Math.max(date.getUTCFullYear(), 1980) - 1980) << 9) | ((date.getUTCMonth() + 1) << 5) | date.getUTCDate();
  return { time, day };
}

/** A ZIP archive with every entry stored (no compression). */
export function zipStored(files: Array<{ path: string; data: Uint8Array }>, modified = new Date()) {
  const encoder = new TextEncoder();
  const { time, day } = dosTime(modified);
  const locals: Uint8Array[] = [];
  const centrals: Uint8Array[] = [];
  let offset = 0;
  for (const file of files) {
    const name = encoder.encode(file.path);
    const crc = crc32(file.data);
    const size = file.data.length;
    const local = new Uint8Array(30 + name.length);
    const lv = new DataView(local.buffer);
    lv.setUint32(0, 0x04034b50, true);
    lv.setUint16(4, 20, true);
    lv.setUint16(6, 0x0800, true); // UTF-8 names
    lv.setUint16(8, 0, true); // stored
    lv.setUint16(10, time, true);
    lv.setUint16(12, day, true);
    lv.setUint32(14, crc, true);
    lv.setUint32(18, size, true);
    lv.setUint32(22, size, true);
    lv.setUint16(26, name.length, true);
    lv.setUint16(28, 0, true);
    local.set(name, 30);
    locals.push(local, file.data);

    const central = new Uint8Array(46 + name.length);
    const cv = new DataView(central.buffer);
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint16(4, 20, true);
    cv.setUint16(6, 20, true);
    cv.setUint16(8, 0x0800, true);
    cv.setUint16(10, 0, true);
    cv.setUint16(12, time, true);
    cv.setUint16(14, day, true);
    cv.setUint32(16, crc, true);
    cv.setUint32(20, size, true);
    cv.setUint32(24, size, true);
    cv.setUint16(28, name.length, true);
    cv.setUint32(42, offset, true);
    central.set(name, 46);
    centrals.push(central);
    offset += local.length + size;
  }
  const centralSize = centrals.reduce((sum, part) => sum + part.length, 0);
  const end = new Uint8Array(22);
  const ev = new DataView(end.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(8, files.length, true);
  ev.setUint16(10, files.length, true);
  ev.setUint32(12, centralSize, true);
  ev.setUint32(16, offset, true);
  const parts = [...locals, ...centrals, end];
  const out = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
  let at = 0;
  for (const part of parts) {
    out.set(part, at);
    at += part.length;
  }
  return out;
}
