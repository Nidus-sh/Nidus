import { AUDIT_TO_WEBHOOK, type WebhookEvent } from "@itam/shared";
import { internal } from "../_generated/api";
import type { Id } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";
import { hasFeature, loadModules } from "./features";

/**
 * Called by writeAudit. When the action maps to a public webhook event and
 * the company has an enabled endpoint subscribed to it (and the API module
 * on), queues one delivery per endpoint and schedules sending it. Companies
 * without endpoints pay one indexed read.
 */
export async function enqueueWebhooks(
  ctx: MutationCtx,
  audit: { tenantId: Id<"tenants">; action: string; entityTable: string; entityId: string; afterJson?: string; createdAt: number },
) {
  const event = AUDIT_TO_WEBHOOK[audit.action];
  if (!event) return 0;
  const endpoints = (
    await ctx.db
      .query("webhookEndpoints")
      .withIndex("by_company", (q) => q.eq("tenantId", audit.tenantId))
      .take(20)
  ).filter((row) => row.enabled && row.events.includes(event));
  if (endpoints.length === 0) return 0;
  if (!hasFeature(await loadModules(ctx, audit.tenantId), "api")) return 0;
  let data: unknown = {};
  if (audit.afterJson) {
    try {
      data = JSON.parse(audit.afterJson) as unknown;
    } catch {
      data = {};
    }
  }
  return await queueDeliveries(ctx, audit.tenantId, endpoints.map((row) => row._id), event, {
    entity: { type: audit.entityTable, id: audit.entityId },
    data,
    occurredAt: new Date(audit.createdAt).toISOString(),
  });
}

export async function queueDeliveries(
  ctx: MutationCtx,
  tenantId: Id<"tenants">,
  endpointIds: Array<Id<"webhookEndpoints">>,
  event: WebhookEvent | "ping",
  body: Record<string, unknown>,
) {
  const now = Date.now();
  for (const endpointId of endpointIds) {
    const deliveryId = await ctx.db.insert("webhookDeliveries", {
      tenantId,
      endpointId,
      event,
      payloadJson: "{}",
      status: "pending",
      attempts: 0,
      createdAt: now,
    });
    await ctx.db.patch(deliveryId, { payloadJson: JSON.stringify({ id: deliveryId, event, ...body }) });
    await ctx.scheduler.runAfter(0, internal.publicApi.deliver, { deliveryId });
  }
  return endpointIds.length;
}
