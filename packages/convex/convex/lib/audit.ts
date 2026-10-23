import type { Id } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";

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
  await ctx.db.insert("auditEvents", {
    action: event.action,
    entityTable: event.entityTable,
    entityId: event.entityId,
    createdAt: Date.now(),
    ...(event.tenantId ? { tenantId: event.tenantId } : {}),
    ...(event.actorUserId ? { actorUserId: event.actorUserId } : {}),
    ...(event.actorOperatorId ? { actorOperatorId: event.actorOperatorId } : {}),
    ...(event.beforeJson ? { beforeJson: event.beforeJson } : {}),
    ...(event.afterJson ? { afterJson: event.afterJson } : {}),
    ...(event.metadataJson ? { metadataJson: event.metadataJson } : {}),
  });
}
