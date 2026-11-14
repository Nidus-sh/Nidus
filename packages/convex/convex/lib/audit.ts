import type { Id } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";
import { enqueueWebhooks } from "./webhooks";

export async function writeAudit(
  ctx: MutationCtx,
  event: {
    tenantId?: Id<"tenants">;
    actorUserId?: Id<"users">;
    actorOperatorId?: Id<"platformOperators">;
    action: string;
    entityTable: string;
    entityId: string;
    beforeJson?: string;
    afterJson?: string;
    metadataJson?: string;
  },
) {
  const createdAt = Date.now();
  await ctx.db.insert("auditEvents", {
    action: event.action,
    entityTable: event.entityTable,
    entityId: event.entityId,
    createdAt,
    ...(event.tenantId ? { tenantId: event.tenantId } : {}),
    ...(event.actorUserId ? { actorUserId: event.actorUserId } : {}),
    ...(event.actorOperatorId ? { actorOperatorId: event.actorOperatorId } : {}),
    ...(event.beforeJson ? { beforeJson: event.beforeJson } : {}),
    ...(event.afterJson ? { afterJson: event.afterJson } : {}),
    ...(event.metadataJson ? { metadataJson: event.metadataJson } : {}),
  });
  // Outbound webhooks (module `api`) follow the audit log.
  if (event.tenantId) {
    await enqueueWebhooks(ctx, {
      tenantId: event.tenantId,
      action: event.action,
      entityTable: event.entityTable,
      entityId: event.entityId,
      afterJson: event.afterJson,
      createdAt,
    });
  }
}
