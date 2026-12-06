/**
 * Scheduled reports (#71): what happens when a scheduled export finishes or
 * fails. The owner gets an inbox notice that links to their exports, plus an
 * email when the schedule asks for one. A failure always reaches the inbox,
 * so a report that stopped arriving does not go unnoticed.
 */
import { EXPORT_FORMAT_LABELS, monthPeriodLabel, type OutboundChannel } from "@itam/shared";
import type { Doc } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";
import { notifyUsers } from "./notifyFanout";

export const SCHEDULED_REPORT_RULE = "scheduled_report";

export async function scheduledJobDone(ctx: MutationCtx, job: Doc<"exportJobs">, error: string | null) {
  if (!job.scheduleId) return;
  const schedule = await ctx.db.get(job.scheduleId);
  if (!schedule || schedule.tenantId !== job.tenantId) return;
  const now = Date.now();
  await ctx.db.patch(schedule._id, {
    lastJobId: job._id,
    lastStatus: error ? "failed" : "ready",
    lastError: error ?? undefined,
    updatedAt: now,
  });
  await notifyOwner(ctx, schedule, {
    key: `report:${job._id}`,
    severity: error ? "urgent" : "info",
    title: error ? `Scheduled report failed: ${schedule.name}` : `Report ready: ${schedule.name}`,
    body: error
      ? `${error} Open Exports to run it again, or check the schedule.`
      : `${job.period ? `${monthPeriodLabel(job.period)}: ` : ""}${job.rowCount ?? 0} rows as ${EXPORT_FORMAT_LABELS[job.format ?? "csv"]}${job.truncated ? " (stopped at the row limit)" : ""}. The file stays in Exports for 7 days.`,
    now,
  });
}

/** Inbox notice (and email when chosen) to the schedule's owner. */
export async function notifyOwner(
  ctx: MutationCtx,
  schedule: Doc<"reportSchedules">,
  notice: { key: string; severity: "info" | "urgent"; title: string; body: string; now: number },
) {
  const channels: OutboundChannel[] = schedule.emailOwner ? ["email"] : [];
  await notifyUsers(ctx, {
    tenantId: schedule.tenantId,
    userIds: [schedule.ownerUserId],
    severity: notice.severity,
    title: notice.title,
    body: notice.body,
    href: "/exports",
    digestKey: notice.key,
    ruleKey: SCHEDULED_REPORT_RULE,
    channels,
    now: notice.now,
    // The person picked the day and hour, so quiet hours do not hold it back.
    forceOutbound: true,
  });
}
