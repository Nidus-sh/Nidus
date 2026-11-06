import { internal } from "../../_generated/api";
import type { Id } from "../../_generated/dataModel";
import type { MutationCtx } from "../../_generated/server";
import type { SecurityEvent } from "./templates";

/**
 * Queues a "was this you?" email after an account security change. Never
 * blocks or fails the change itself: delivery runs in a scheduled action and
 * quietly skips when email is not configured.
 */
export async function queueSecurityNotice(
  ctx: MutationCtx,
  input: {
    to: string | null | undefined;
    event: SecurityEvent;
    tenantId?: Id<"tenants">;
    /** Short, non-secret context such as a passkey nickname. */
    detail?: string;
  },
) {
  const to = input.to?.trim().toLowerCase() ?? "";
  if (!to.includes("@")) {
    return;
  }
  await ctx.scheduler.runAfter(0, internal.emails.sendSecurityNotice, {
    to,
    event: input.event,
    occurredAt: Date.now(),
    ...(input.tenantId ? { tenantId: input.tenantId } : {}),
    ...(input.detail ? { detail: input.detail.slice(0, 120) } : {}),
  });
}
