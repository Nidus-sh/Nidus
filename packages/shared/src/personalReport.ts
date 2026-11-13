/**
 * My mileage report and My time report (#95): one person's own trips or time
 * for one finished month, with totals by approval status. The person is
 * whoever runs the report (or owns the schedule); nobody else's rows are in
 * it. The convex side reads the rows (personalReports.ts); this module
 * formats them as CSV, XLSX and a printable PDF.
 */

import { EXPORT_COLUMNS, EXPORT_NUMERIC_COLUMNS, toCsv } from "./dataExport";
import { amountToMinor, monthPeriodLabel, tablesPdf } from "./monthEnd";
import { zonedStamp } from "./timeZone";
import { toXlsxWorkbook } from "./xlsx";

export type PersonalReportKind = "mileage_report" | "time_report";

export type PersonalReport = {
  kind: PersonalReportKind;
  companyName: string;
  personName: string;
  period: string;
  timeZone: string;
  generatedAt: number;
  /** Rows in EXPORT_COLUMNS[kind] order, oldest day first. */
  rows: string[][];
  truncated: boolean;
};

export const PERSONAL_REPORT_SUMMARY_COLUMNS: Record<PersonalReportKind, readonly string[]> = {
  mileage_report: ["item", "trips", "distance", "currency", "reimbursement", "tolls_parking"],
  time_report: ["item", "entries", "hours", "billable_hours", "currency", "labor_cost"],
};

const TITLES: Record<PersonalReportKind, { report: string; sheet: string; note: string }> = {
  mileage_report: {
    report: "Mileage report",
    sheet: "Trips",
    note: "Trips you drove that are dated in the month, whatever their status. Approved or paid trips are what is owed or was paid.",
  },
  time_report: {
    report: "Time report",
    sheet: "Time",
    note: "Your time entries dated in the month, whatever their status. Approved or paid entries are the ones that count toward cost.",
  },
};

/** Status groups in the summary. "All" always shows; the others only when they have rows. */
const GROUPS: Array<{ label: string; statuses: readonly string[] | null }> = [
  { label: "All", statuses: null },
  { label: "Approved or paid", statuses: ["approved", "paid"] },
  { label: "Waiting for approval", statuses: ["submitted"] },
  { label: "Draft", statuses: ["draft"] },
  { label: "Rejected", statuses: ["rejected"] },
];

function minorText(minor: number) {
  const sign = minor < 0 ? "-" : "";
  const abs = Math.abs(minor);
  return `${sign}${Math.floor(abs / 100)}.${String(abs % 100).padStart(2, "0")}`;
}

const round1 = (value: number) => String(Number(value.toFixed(1)));

/** One row per status group and currency, with counts, distance or hours, and money totals. */
export function personalReportSummary(report: PersonalReport): string[][] {
  const columns = EXPORT_COLUMNS[report.kind];
  const at = (name: string) => columns.indexOf(name);
  const status = at("status");
  const currency = at("currency");
  const money = report.kind === "mileage_report" ? ["reimbursement", "tolls_parking"] : ["labor_cost"];
  const out: string[][] = [];
  for (const group of GROUPS) {
    const rows = report.rows.filter((row) => group.statuses === null || group.statuses.includes(row[status] ?? ""));
    if (rows.length === 0 && group.statuses !== null) continue;

    let measure: string[];
    if (report.kind === "mileage_report") {
      const byUnit = new Map<string, number>();
      for (const row of rows) {
        const unit = row[at("unit")] || "?";
        byUnit.set(unit, (byUnit.get(unit) ?? 0) + (Number(row[at("distance")]) || 0));
      }
      const distance = [...byUnit.entries()]
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([unit, sum]) => `${round1(sum)} ${unit}`)
        .join("; ");
      measure = [String(rows.length), distance];
    } else {
      const hours = rows.reduce((sum, row) => sum + (Number(row[at("hours")]) || 0), 0);
      const billable = rows
        .filter((row) => row[at("billable")] === "Yes")
        .reduce((sum, row) => sum + (Number(row[at("hours")]) || 0), 0);
      measure = [String(rows.length), hours.toFixed(2), billable.toFixed(2)];
    }

    const totals = new Map<string, number[]>();
    for (const row of rows) {
      const amounts = money.map((name) => amountToMinor(row[at(name)] ?? ""));
      if (amounts.every((amount) => amount === null)) continue;
      const code = row[currency] || "?";
      const sums = totals.get(code) ?? money.map(() => 0);
      amounts.forEach((amount, i) => {
        sums[i]! += amount ?? 0;
      });
      totals.set(code, sums);
    }
    const currencies = [...totals.keys()].sort();
    if (currencies.length === 0) {
      out.push([group.label, ...measure, "", ...money.map(() => "")]);
    }
    currencies.forEach((code, i) => {
      // The count and distance or hours go on the group's first row only, so they are not read twice.
      out.push([group.label, ...(i === 0 ? measure : measure.map(() => "")), code, ...totals.get(code)!.map(minorText)]);
    });
  }
  return out;
}

function headerLines(report: PersonalReport) {
  const titles = TITLES[report.kind];
  return [
    `${report.companyName} - ${titles.report} - ${report.personName} - ${monthPeriodLabel(report.period)}`,
    `Generated ${zonedStamp(report.generatedAt, report.timeZone)}`,
    titles.note,
    ...(report.truncated ? ["This report stopped at the row limit; some rows are missing."] : []),
  ];
}

/** The rows only, in EXPORT_COLUMNS order. Formula-protected like every export. */
export function personalReportCsv(report: PersonalReport) {
  return toCsv(EXPORT_COLUMNS[report.kind], report.rows);
}

/** A Summary sheet, then the rows. */
export function personalReportXlsx(report: PersonalReport) {
  const summaryColumns = PERSONAL_REPORT_SUMMARY_COLUMNS[report.kind];
  const blank = summaryColumns.map(() => "");
  const about = headerLines(report).map((line) => [line, ...blank.slice(1)]);
  const columns = EXPORT_COLUMNS[report.kind];
  return toXlsxWorkbook(
    [
      {
        name: "Summary",
        headers: summaryColumns,
        rows: [...personalReportSummary(report), blank, ...about],
        numericColumns: new Set(
          summaryColumns.flatMap((name, i) => (name === "item" || name === "currency" || name === "distance" ? [] : [i])),
        ),
      },
      {
        name: TITLES[report.kind].sheet,
        headers: columns,
        rows: report.rows,
        numericColumns: new Set(EXPORT_NUMERIC_COLUMNS[report.kind].map((name) => columns.indexOf(name))),
      },
    ],
    new Date(report.generatedAt),
  );
}

/** A printable landscape PDF: header, summary, then the rows. */
export function personalReportPdf(report: PersonalReport) {
  const [title, ...about] = headerLines(report);
  return tablesPdf({
    title: title!,
    about,
    tables: [
      { title: "Summary", columns: PERSONAL_REPORT_SUMMARY_COLUMNS[report.kind], rows: personalReportSummary(report) },
      { title: `${TITLES[report.kind].sheet} (${report.rows.length})`, columns: EXPORT_COLUMNS[report.kind], rows: report.rows },
    ],
    footer: `${report.companyName} - ${report.personName} - ${monthPeriodLabel(report.period)}`,
  });
}
