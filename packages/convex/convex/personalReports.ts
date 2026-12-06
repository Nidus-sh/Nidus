/**
 * My mileage report and My time report (#95). Each is an ordinary export job
 * (dataExports.ts): audited, listed in the person's exports, kept 7 days, and
 * schedulable monthly (a scheduled run covers the month before the run).
 *
 * The person in the report is always the one who asked for it
 * (`exportJobs.requestedByUserId`; the schedule's owner for a scheduled run):
 * trips where they are the driver, time entries that are theirs. Every status
 * is listed; the summary splits approved or paid from the rest. Entry days are
 * calendar dates, so the month is matched on the day text.
 *
 * Formatting lives in shared personalReport.ts.
 */

import {
  EXPORT_COLUMNS,
  EXPORT_MAX_ROWS,
  effectiveTimeZone,
  minorToAmount,
  periodDays,
  personalReportCsv,
  personalReportPdf,
  personalReportXlsx,
  XLSX_CONTENT_TYPE,
  zonedDate,
  type PersonalReportKind,
} from "@itam/shared";
import { paginationOptsValidator } from "convex/server";
import { v } from "convex/values";
import { internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import { internalQuery, type ActionCtx, type QueryCtx } from "./_generated/server";

const PAGE = 200;

type Page = { rows: Array<{ day: string; cells: string[] }>; isDone: boolean; continueCursor: string };
const empty: Page = { rows: [], isDone: true, continueCursor: "" };

const money = (minor: number | undefined) => (minor === undefined ? "" : minorToAmount(minor));

async function loadJob(ctx: QueryCtx, jobId: Id<"exportJobs">, kind: PersonalReportKind) {
  const job = await ctx.db.get(jobId);
  const days = job?.period ? periodDays(job.period) : null;
  if (!job || job.kind !== kind || !days) return null;
  return { job, days };
}

/** Names of the records rows point at, checked against the company. */
function namer(ctx: QueryCtx, tenantId: Id<"tenants">) {
  const cache = new Map<string, string>();
  return async (id: Id<"projects"> | Id<"vehicles"> | Id<"locations"> | Id<"projectTasks"> | undefined) => {
    if (!id) return "";
    if (!cache.has(id)) {
      const doc = await ctx.db.get(id);
      const name = !doc || doc.tenantId !== tenantId ? "" : "title" in doc ? doc.title : "path" in doc ? doc.path : doc.name;
      cache.set(id, name);
    }
    return cache.get(id) ?? "";
  };
}

export const mileagePage = internalQuery({
  args: { jobId: v.id("exportJobs"), paginationOpts: paginationOptsValidator },
  handler: async (ctx, args): Promise<Page> => {
    const loaded = await loadJob(ctx, args.jobId, "mileage_report");
    if (!loaded) return empty;
    const { job, days } = loaded;
    const result = await ctx.db
      .query("mileageTrips")
      .withIndex("by_company_driver_day", (q) =>
        q.eq("tenantId", job.tenantId).eq("driverUserId", job.requestedByUserId).gte("day", days.from).lte("day", days.to),
      )
      .paginate(args.paginationOpts);
    const name = namer(ctx, job.tenantId);
    const timeZone = effectiveTimeZone(job.timeZone);
    const rows: Page["rows"] = [];
    for (const trip of result.page) {
      const stops: string[] = [];
      for (const stop of trip.stops ?? []) stops.push((await name(stop.locationId)) || (stop.text ?? ""));
      const values: Record<string, string> = {
        date: trip.day,
        project: await name(trip.projectId),
        vehicle: await name(trip.vehicleId),
        from: (await name(trip.fromLocationId)) || (trip.fromText ?? ""),
        via: stops.filter(Boolean).join("; "),
        to: (await name(trip.toLocationId)) || (trip.toText ?? ""),
        round_trip: trip.roundTrip ? "Yes" : "No",
        purpose: trip.purpose,
        odometer_start: trip.odometerStart === undefined ? "" : String(trip.odometerStart),
        odometer_end: trip.odometerEnd === undefined ? "" : String(trip.odometerEnd),
        distance: String(trip.distance),
        unit: trip.unit,
        // Rates may hold fractions of a cent (72.5), so they are not rounded to cents.
        rate: trip.rateMinor === undefined ? "" : String(trip.rateMinor / 100),
        reimbursement: money(trip.reimbursementMinor),
        tolls_parking: money(trip.expenseMinor),
        currency: trip.currency ?? trip.expenseCurrency ?? "",
        status: trip.status,
        paid_date: trip.paidAt === undefined ? "" : zonedDate(trip.paidAt, timeZone),
        notes: trip.notes ?? "",
      };
      rows.push({ day: trip.day, cells: EXPORT_COLUMNS.mileage_report.map((column) => values[column] ?? "") });
    }
    return { rows, isDone: result.isDone, continueCursor: result.continueCursor };
  },
});

export const timePage = internalQuery({
  args: { jobId: v.id("exportJobs"), paginationOpts: paginationOptsValidator },
  handler: async (ctx, args): Promise<Page> => {
    const loaded = await loadJob(ctx, args.jobId, "time_report");
    if (!loaded) return empty;
    const { job, days } = loaded;
    const result = await ctx.db
      .query("timeEntries")
      .withIndex("by_company_user_day", (q) =>
        q.eq("tenantId", job.tenantId).eq("userId", job.requestedByUserId).gte("day", days.from).lte("day", days.to),
      )
      .paginate(args.paginationOpts);
    const name = namer(ctx, job.tenantId);
    const rows: Page["rows"] = [];
    for (const entry of result.page) {
      const values: Record<string, string> = {
        date: entry.day,
        project: await name(entry.projectId),
        task: await name(entry.taskId),
        hours: (entry.minutes / 60).toFixed(2),
        billable: entry.billable ? "Yes" : "No",
        hourly_cost: money(entry.rateMinor),
        labor_cost: money(entry.costMinor),
        currency: entry.costMinor === undefined && entry.rateMinor === undefined ? "" : (entry.currency ?? ""),
        status: entry.status,
        notes: entry.notes ?? "",
      };
      rows.push({ day: entry.day, cells: EXPORT_COLUMNS.time_report.map((column) => values[column] ?? "") });
    }
    return { rows, isDone: result.isDone, continueCursor: result.continueCursor };
  },
});

export const personName = internalQuery({
  args: { userId: v.id("users") },
  handler: async (ctx, args) => (await ctx.db.get(args.userId))?.displayName ?? "",
});

/** Reads the person's rows for the month, then writes the file in the job's format. */
export async function buildPersonalReport(ctx: ActionCtx, job: Doc<"exportJobs">, companyName: string) {
  const kind = job.kind as PersonalReportKind;
  const page = kind === "mileage_report" ? internal.personalReports.mileagePage : internal.personalReports.timePage;
  const collected: Page["rows"] = [];
  let truncated = false;
  let cursor: string | null = null;
  for (;;) {
    const result: Page = await ctx.runQuery(page, { jobId: job._id, paginationOpts: { numItems: PAGE, cursor } });
    collected.push(...result.rows);
    if (collected.length > EXPORT_MAX_ROWS) {
      truncated = true;
      collected.length = EXPORT_MAX_ROWS;
      break;
    }
    if (result.isDone) break;
    cursor = result.continueCursor;
  }
  collected.sort((left, right) => left.day.localeCompare(right.day));
  const report = {
    kind,
    companyName,
    personName: await ctx.runQuery(internal.personalReports.personName, { userId: job.requestedByUserId }),
    period: job.period!,
    timeZone: effectiveTimeZone(job.timeZone),
    generatedAt: Date.now(),
    rows: collected.map((row) => row.cells),
    truncated,
  };
  const blob =
    job.format === "pdf"
      ? new Blob([personalReportPdf(report)], { type: "application/pdf" })
      : job.format === "xlsx"
        ? new Blob([personalReportXlsx(report) as Uint8Array<ArrayBuffer>], { type: XLSX_CONTENT_TYPE })
        : new Blob([personalReportCsv(report)], { type: "text/csv;charset=utf-8" });
  return { blob, rowCount: report.rows.length, truncated };
}
