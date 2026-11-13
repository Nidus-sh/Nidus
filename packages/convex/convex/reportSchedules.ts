/**
 * Scheduled reports (#71). A person schedules one of the exports they can
 * already run by hand, weekly or monthly at an hour (UTC). Each run is an
 * ordinary export job under the owner's name, so it shows in their recent
 * exports, follows the same retention, and is audited the same way. Before
 * every run the owner's permissions are checked again: if they can no longer
 * export the module (or are now location-scoped, or left), the schedule pauses
 * and says why. Finished and failed runs reach the owner's inbox
 * (lib/reportSchedules.ts).
 */
import {
  canExport,
  describeReportCadence,
  effectiveTimeZone,
  EXPORT_FORMAT_LABELS,
  exportFormatsFor,
  exportHasArchived,
  exportUsesPeriod,
  exportIsPersonal,
  nextReportRun,
  previousMonthPeriod,
  REPORT_NAME_MAX,
  REPORT_SCHEDULES_PER_COMPANY,
  REPORT_SCHEDULES_PER_USER,
  reportCadenceError,
  EXPORT_KIND_LABELS,
  type ExportKind,
  type Permission,
  type ReportCadence,
} from "@itam/shared";
import { v } from "convex/values";
import { internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import { internalMutation, mutation, query, type MutationCtx } from "./_generated/server";
import { queueExport } from "./dataExports";
import { grantsForUser, requireActor } from "./lib/access";
import { writeAudit } from "./lib/audit";
import { itamError } from "./lib/errors";
import { assertUnscoped, denialFor, loadLocationScope } from "./lib/locationScope";
import { notifyOwner } from "./lib/reportSchedules";
import { assertModuleOn } from "./lib/features";
import { assetStatus, exportFormat, exportKind, reportFrequency } from "./validators";

const DUE_BATCH = 25;

const scheduleFields = {
  name: v.string(),
  kind: exportKind,
  format: exportFormat,
  includeArchived: v.boolean(),
  assetStatus: v.optional(assetStatus),
  frequency: reportFrequency,
  dayOfWeek: v.optional(v.number()),
  dayOfMonth: v.optional(v.number()),
  hourUtc: v.number(),
  emailOwner: v.boolean(),
};

type ScheduleInput = {
  name: string;
  kind: ExportKind;
  format: Doc<"reportSchedules">["format"];
  includeArchived: boolean;
  assetStatus?: Doc<"reportSchedules">["assetStatus"];
  frequency: Doc<"reportSchedules">["frequency"];
  dayOfWeek?: number;
  dayOfMonth?: number;
  hourUtc: number;
  emailOwner: boolean;
};

function cadenceOf(row: Pick<Doc<"reportSchedules">, "frequency" | "dayOfWeek" | "dayOfMonth" | "hourUtc">): ReportCadence {
  return { frequency: row.frequency, dayOfWeek: row.dayOfWeek, dayOfMonth: row.dayOfMonth, hourUtc: row.hourUtc };
}

/** Validated, normalized fields for a schedule row. */
function cleanInput(input: ScheduleInput, permissions: readonly Permission[]) {
  if (!canExport(input.kind, permissions)) {
    throw itamError("FORBIDDEN", "You cannot export this module.");
  }
  const name = input.name.trim().replace(/\s+/g, " ") || `${EXPORT_KIND_LABELS[input.kind]} report`;
  if (name.length > REPORT_NAME_MAX) {
    throw itamError("BAD_REQUEST", `Name must be ${REPORT_NAME_MAX} characters or fewer.`);
  }
  const cadence: ReportCadence =
    input.frequency === "weekly"
      ? { frequency: "weekly", dayOfWeek: input.dayOfWeek, hourUtc: input.hourUtc }
      : { frequency: "monthly", dayOfMonth: input.dayOfMonth, hourUtc: input.hourUtc };
  const error = reportCadenceError(cadence);
  if (error) {
    throw itamError("BAD_REQUEST", error);
  }
  if (!exportFormatsFor(input.kind).includes(input.format)) {
    throw itamError("BAD_REQUEST", `${EXPORT_KIND_LABELS[input.kind]} cannot be scheduled as ${EXPORT_FORMAT_LABELS[input.format]}.`);
  }
  // A month-end report covers the month before each run, so it runs monthly (#72).
  if (exportUsesPeriod(input.kind) && cadence.frequency !== "monthly") {
    throw itamError("BAD_REQUEST", `${EXPORT_KIND_LABELS[input.kind]} covers the month before each run, so it runs monthly. Pick a day of the month.`);
  }
  const status = input.kind === "assets" ? input.assetStatus : undefined;
  return {
    name,
    kind: input.kind,
    format: input.format,
    includeArchived: exportHasArchived(input.kind) && input.includeArchived,
    assetStatus: status,
    frequency: cadence.frequency,
    dayOfWeek: cadence.dayOfWeek,
    dayOfMonth: cadence.dayOfMonth,
    hourUtc: cadence.hourUtc,
    emailOwner: input.emailOwner,
  };
}

async function requireOwnSchedule(ctx: MutationCtx, scheduleId: Id<"reportSchedules">) {
  const access = await requireActor(ctx);
  await assertModuleOn(ctx, access.company._id, "exports");
  const schedule = await ctx.db.get(scheduleId);
  if (!schedule || schedule.tenantId !== access.company._id || schedule.ownerUserId !== access.user._id) {
    throw itamError("NOT_FOUND", "Scheduled report was not found.");
  }
  return { access, schedule };
}

/** The signed-in person's scheduled reports. */
export const listMine = query({
  args: {},
  handler: async (ctx) => {
    const access = await requireActor(ctx);
    const rows = await ctx.db
      .query("reportSchedules")
      .withIndex("by_company_owner", (q) => q.eq("tenantId", access.company._id).eq("ownerUserId", access.user._id))
      .take(REPORT_SCHEDULES_PER_USER + 5);
    return {
      limit: REPORT_SCHEDULES_PER_USER,
      schedules: rows
        .sort((left, right) => left.createdAt - right.createdAt)
        .map((row) => ({
          id: row._id,
          name: row.name,
          kind: row.kind,
          format: row.format,
          includeArchived: row.includeArchived,
          assetStatus: row.assetStatus ?? null,
          frequency: row.frequency,
          dayOfWeek: row.dayOfWeek ?? null,
          dayOfMonth: row.dayOfMonth ?? null,
          hourUtc: row.hourUtc,
          cadence: describeReportCadence(cadenceOf(row), effectiveTimeZone(access.company.timeZone)),
          emailOwner: row.emailOwner,
          enabled: row.enabled,
          allowed: canExport(row.kind, access.permissions),
          nextRunAt: row.enabled ? row.nextRunAt : null,
          lastRunAt: row.lastRunAt ?? null,
          lastStatus: row.lastStatus ?? null,
          lastError: row.lastError ?? null,
        })),
    };
  },
});

export const create = mutation({
  args: scheduleFields,
  handler: async (ctx, args) => {
    const access = await requireActor(ctx);
    await assertModuleOn(ctx, access.company._id, "exports");
    const fields = cleanInput(args, access.permissions);
    if (!exportIsPersonal(fields.kind)) {
      assertUnscoped(await loadLocationScope(ctx, access), denialFor(access, "report.scheduled"), "A scheduled report");
    }
    const mine = await ctx.db
      .query("reportSchedules")
      .withIndex("by_company_owner", (q) => q.eq("tenantId", access.company._id).eq("ownerUserId", access.user._id))
      .take(REPORT_SCHEDULES_PER_USER);
    if (mine.length >= REPORT_SCHEDULES_PER_USER) {
      throw itamError("BAD_REQUEST", `You can keep up to ${REPORT_SCHEDULES_PER_USER} scheduled reports. Delete one first.`);
    }
    const company = await ctx.db
      .query("reportSchedules")
      .withIndex("by_company", (q) => q.eq("tenantId", access.company._id))
      .take(REPORT_SCHEDULES_PER_COMPANY);
    if (company.length >= REPORT_SCHEDULES_PER_COMPANY) {
      throw itamError("BAD_REQUEST", `This company already has ${REPORT_SCHEDULES_PER_COMPANY} scheduled reports.`);
    }
    const now = Date.now();
    const scheduleId = await ctx.db.insert("reportSchedules", {
      tenantId: access.company._id,
      ownerUserId: access.user._id,
      ...fields,
      enabled: true,
      nextRunAt: nextReportRun(fields, now, effectiveTimeZone(access.company.timeZone)),
      createdAt: now,
      updatedAt: now,
    });
    await writeAudit(ctx, {
      tenantId: access.company._id,
      actorUserId: access.user._id,
      action: "report.scheduled",
      entityTable: "reportSchedules",
      entityId: scheduleId,
      afterJson: JSON.stringify(fields),
    });
    return { scheduleId };
  },
});

export const update = mutation({
  args: { scheduleId: v.id("reportSchedules"), enabled: v.boolean(), ...scheduleFields },
  handler: async (ctx, args) => {
    const { access, schedule } = await requireOwnSchedule(ctx, args.scheduleId);
    const { scheduleId: _id, enabled, ...input } = args;
    const fields = cleanInput(input, access.permissions);
    if (enabled && !exportIsPersonal(fields.kind)) {
      assertUnscoped(await loadLocationScope(ctx, access), denialFor(access, "report.scheduled"), "A scheduled report");
    }
    const now = Date.now();
    const cadenceChanged =
      describeReportCadence(cadenceOf(schedule)) !== describeReportCadence(fields) || (enabled && !schedule.enabled);
    await ctx.db.patch(schedule._id, {
      ...fields,
      enabled,
      ...(cadenceChanged ? { nextRunAt: nextReportRun(fields, now, effectiveTimeZone(access.company.timeZone)) } : {}),
      ...(enabled && !schedule.enabled ? { lastError: undefined } : {}),
      updatedAt: now,
    });
    await writeAudit(ctx, {
      tenantId: access.company._id,
      actorUserId: access.user._id,
      action: "report.schedule_updated",
      entityTable: "reportSchedules",
      entityId: schedule._id,
      beforeJson: JSON.stringify({ ...cleanStored(schedule) }),
      afterJson: JSON.stringify({ ...fields, enabled }),
    });
    return { scheduleId: schedule._id };
  },
});

function cleanStored(row: Doc<"reportSchedules">) {
  return {
    name: row.name,
    kind: row.kind,
    format: row.format,
    includeArchived: row.includeArchived,
    assetStatus: row.assetStatus,
    frequency: row.frequency,
    dayOfWeek: row.dayOfWeek,
    dayOfMonth: row.dayOfMonth,
    hourUtc: row.hourUtc,
    emailOwner: row.emailOwner,
    enabled: row.enabled,
  };
}

export const remove = mutation({
  args: { scheduleId: v.id("reportSchedules") },
  handler: async (ctx, args) => {
    const { access, schedule } = await requireOwnSchedule(ctx, args.scheduleId);
    await ctx.db.delete(schedule._id);
    await writeAudit(ctx, {
      tenantId: access.company._id,
      actorUserId: access.user._id,
      action: "report.schedule_deleted",
      entityTable: "reportSchedules",
      entityId: schedule._id,
      beforeJson: JSON.stringify(cleanStored(schedule)),
    });
    return { removed: true };
  },
});

/** Runs a schedule now, without moving its next run. */
export const runNow = mutation({
  args: { scheduleId: v.id("reportSchedules") },
  handler: async (ctx, args) => {
    const { access, schedule } = await requireOwnSchedule(ctx, args.scheduleId);
    if (!canExport(schedule.kind, access.permissions)) {
      throw itamError("FORBIDDEN", "You cannot export this module.");
    }
    if (!exportIsPersonal(schedule.kind)) {
      assertUnscoped(await loadLocationScope(ctx, access), denialFor(access, "export.requested"), "An export");
    }
    const queued = await queueExport(ctx, {
      company: access.company,
      userId: access.user._id,
      kind: schedule.kind,
      format: schedule.format,
      includeArchived: schedule.includeArchived,
      assetStatus: schedule.assetStatus,
      scheduleId: schedule._id,
      period: previousMonthPeriod(Date.now(), effectiveTimeZone(access.company.timeZone)),
    });
    if (!queued.ok) {
      throw itamError("BAD_REQUEST", queued.message);
    }
    await ctx.db.patch(schedule._id, { lastRunAt: Date.now(), updatedAt: Date.now() });
    return { jobId: queued.jobId };
  },
});

/* ------------------------------------- cron ------------------------------------ */

/** Why the owner cannot run this schedule now, or null when they can. */
async function ownerBlocker(ctx: MutationCtx, schedule: Doc<"reportSchedules">) {
  const company = await ctx.db.get(schedule.tenantId);
  if (!company || company.status !== "active") {
    return { company: null, message: "The company is suspended." };
  }
  const user = await ctx.db.get(schedule.ownerUserId);
  if (!user || user.tenantId !== schedule.tenantId || user.isArchived || !user.accountEnabled) {
    return { company, message: "The person who scheduled this report no longer has an account." };
  }
  const { permissions } = await grantsForUser(ctx, user);
  if (!canExport(schedule.kind, permissions)) {
    return { company, message: `You can no longer export ${EXPORT_KIND_LABELS[schedule.kind].toLowerCase()}, so the schedule was paused.` };
  }
  const scope = exportIsPersonal(schedule.kind) ? { all: true } : await loadLocationScope(ctx, { user, permissions });
  if (!scope.all) {
    return { company, message: "You now work in some locations only, so company-wide reports were paused." };
  }
  return { company, message: null };
}

/** Every 15 minutes: start the reports that are due. Missed runs are not repeated. */
export const runDue = internalMutation({
  args: {},
  handler: async (ctx) => {
    const now = Date.now();
    const due = await ctx.db
      .query("reportSchedules")
      .withIndex("by_enabled_next", (q) => q.eq("enabled", true).lte("nextRunAt", now))
      .take(DUE_BATCH);
    let started = 0;
    for (const schedule of due) {
      const timeZone = effectiveTimeZone((await ctx.db.get(schedule.tenantId))?.timeZone);
      const nextRunAt = nextReportRun(cadenceOf(schedule), now, timeZone);
      const blocker = await ownerBlocker(ctx, schedule);
      if (!blocker.company || blocker.message) {
        await ctx.db.patch(schedule._id, {
          enabled: false,
          nextRunAt,
          lastRunAt: now,
          lastStatus: "skipped",
          lastError: blocker.message ?? "The company is suspended.",
          updatedAt: now,
        });
        if (blocker.company) {
          await notifyOwner(ctx, schedule, {
            key: `report-paused:${schedule._id}:${now}`,
            severity: "urgent",
            title: `Scheduled report paused: ${schedule.name}`,
            body: blocker.message ?? "",
            now,
          });
        }
        continue;
      }
      const queued = await queueExport(ctx, {
        company: blocker.company,
        userId: schedule.ownerUserId,
        kind: schedule.kind,
        format: schedule.format,
        includeArchived: schedule.includeArchived,
        assetStatus: schedule.assetStatus,
        scheduleId: schedule._id,
        // Ignored unless the kind covers a month: a run on the 1st reports on the month before.
        period: previousMonthPeriod(now, timeZone),
      });
      await ctx.db.patch(schedule._id, {
        nextRunAt,
        lastRunAt: now,
        ...(queued.ok ? {} : { lastStatus: "skipped" as const, lastError: queued.message }),
        updatedAt: now,
      });
      if (queued.ok) {
        started += 1;
      } else {
        await notifyOwner(ctx, schedule, {
          key: `report-skipped:${schedule._id}:${now}`,
          severity: "urgent",
          title: `Scheduled report skipped: ${schedule.name}`,
          body: `${queued.message} It runs again ${describeReportCadence(cadenceOf(schedule), timeZone).toLowerCase()}.`,
          now,
        });
      }
    }
    if (due.length === DUE_BATCH) {
      await ctx.scheduler.runAfter(0, internal.reportSchedules.runDue, {});
    }
    return { due: due.length, started };
  },
});
