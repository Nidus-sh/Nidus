export type TabularExport = {
  title: string;
  headers: string[];
  rows: string[][];
  preamble?: string[];
};

function xmlEscape(value: string) {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function sheetName(title: string) {
  const cleaned = title.replace(/[:\\/?*[\]]/g, " ").trim() || "Report";
  return xmlEscape(cleaned.slice(0, 31));
}

/** Excel 2003 XML Spreadsheet. Excel opens this without an OOXML zip library. */
export function toExcelSpreadsheetMl(table: TabularExport) {
  const cell = (value: string) => `<Cell><Data ss:Type="String">${xmlEscape(value)}</Data></Cell>`;
  const preamble = (table.preamble ?? []).map((line) => `<Row>${cell(line)}</Row>`).join("");
  const gap = preamble ? "<Row></Row>" : "";
  const header = `<Row>${table.headers.map((column) => cell(column)).join("")}</Row>`;
  const body = table.rows.map((row) => `<Row>${row.map((column) => cell(column)).join("")}</Row>`).join("");
  return `<?xml version="1.0"?>\n<?mso-application progid="Excel.Sheet"?>\n<Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet" xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet"><Worksheet ss:Name="${sheetName(table.title)}"><Table>${preamble}${gap}${header}${body}</Table></Worksheet></Workbook>`;
}

function pdfEscape(value: string) {
  return value
    .replace(/[^\x20-\x7E]/g, "?")
    .replace(/\\/g, "\\\\")
    .replace(/\(/g, "\\(")
    .replace(/\)/g, "\\)");
}

function pageStream(lines: string[]) {
  const commands = ["BT", "/F1 10 Tf", "48 760 Td"];
  lines.forEach((line, index) => {
    if (index > 0) {
      commands.push("0 -16 Td");
    }
    commands.push(`(${pdfEscape(line.slice(0, 110))}) Tj`);
  });
  commands.push("ET");
  return commands.join("\n");
}

/** Single-font PDF 1.4. Text is ASCII so the stream length is the string length. */
export function toPdfDocument(table: TabularExport) {
  const lines = [
    table.title,
    ...(table.preamble ?? []),
    table.headers.join(" | "),
    ...table.rows.map((row) => row.join(" | ")),
  ];
  if (lines.length === 1) {
    lines.push("(no rows)");
  }
  const pages: string[][] = [];
  for (let index = 0; index < lines.length; index += 42) {
    pages.push(lines.slice(index, index + 42));
  }
  const streams = pages.map((page) => pageStream(page));
  const objects: string[] = [];
  const pageIds = streams.map((_, index) => 4 + index * 2);
  const contentIds = streams.map((_, index) => 5 + index * 2);
  objects[1] = "<< /Type /Catalog /Pages 2 0 R >>";
  objects[2] = `<< /Type /Pages /Count ${streams.length} /Kids [${pageIds.map((id) => `${id} 0 R`).join(" ")}] >>`;
  objects[3] = "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>";
  streams.forEach((stream, index) => {
    const pageId = pageIds[index] ?? 0;
    const contentId = contentIds[index] ?? 0;
    objects[pageId] =
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents ${contentId} 0 R /Resources << /Font << /F1 3 0 R >> >> >>`;
    objects[contentId] = `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`;
  });

  let body = "%PDF-1.4\n";
  const offsets: number[] = [0];
  for (let id = 1; id < objects.length; id += 1) {
    const source = objects[id];
    if (!source) {
      continue;
    }
    offsets[id] = body.length;
    body += `${id} 0 obj\n${source}\nendobj\n`;
  }
  const xrefStart = body.length;
  const size = objects.length;
  body += `xref\n0 ${size}\n`;
  body += "0000000000 65535 f \n";
  for (let id = 1; id < size; id += 1) {
    body += `${String(offsets[id] ?? 0).padStart(10, "0")} 00000 n \n`;
  }
  body += `trailer << /Size ${size} /Root 1 0 R >>\nstartxref\n${xrefStart}\n%%EOF`;
  return body;
}
