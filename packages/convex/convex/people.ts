import { LIST_CAP } from "@itam/shared";
import { v } from "convex/values";
import type { Id } from "./_generated/dataModel";
import type { MutationCtx, QueryCtx } from "./_generated/server";
import { mutation, query } from "./_generated/server";
import { requirePermission } from "./lib/access";
import { writeAudit } from "./lib/audit";
import { requireCompanyDoc } from "./lib/company";
import { itamError } from "./lib/errors";
import { personLifecycle } from "./validators";

export const list = query({
  args: {},
  handler: async (ctx) => {
    const access = await requirePermission(ctx, "people.read");
    const rows = await ctx.db
      .query("users")
      .withIndex("by_tenant", (q) => q.eq("tenantId", access.company._id))
      .take(LIST_CAP + 1);
    const visible = rows.filter((person) => !person.isArchived).slice(0, LIST_CAP);
    const people = [];
    for (const person of visible) {
      const counts = await assignmentCounts(ctx, access.company._id, person._id);
      people.push({
        id: person._id,
        displayName: person.displayName,
        email: person.email ?? null,
        userPrincipalName: person.userPrincipalName ?? null,
        department: person.department ?? null,
        jobTitle: person.jobTitle ?? null,
        lifecycle: person.lifecycle,
        activeAssignmentCount: counts.active,
        returnRequestedCount: counts.returnRequested,
      });
    }
    return {
      people,
      capped: rows.length > LIST_CAP,
    };
  },
});

export const get = query({
  args: { userId: v.id("users") },
  handler: async (ctx, args) => {
    const access = await requirePermission(ctx, "people.read");
    const person = await requireCompanyDoc(
      await ctx.db.get(args.userId),
      access.company._id,
      "That person was not found.",
    );
    if (person.isArchived) {
      throw itamError("NOT_FOUND", "That person was not found.");
    }
    const rows = await ctx.db
      .query("custodyAssignments")
      .withIndex("by_company_and_assignee", (q) =>
        q.eq("tenantId", access.company._id).eq("assigneeId", person._id),
      )
      .take(LIST_CAP + 1);
    const capped = rows.length > LIST_CAP;
    const ordered = rows.slice(0, LIST_CAP).sort((left, right) => right.assignedAt - left.assignedAt);
    const history = [];
    for (const row of ordered) {
      const asset = await ctx.db.get(row.assetId);
      if (!asset || asset.tenantId !== access.company._id) {
        continue;
      }
      history.push({
        assignmentId: row._id,
        assetId: asset._id,
        assetTag: asset.assetTag,
        assetName: asset.name,
        status: row.status,
        assignedAt: row.assignedAt,
        returnedAt: row.returnedAt ?? null,
        returnCondition: row.returnCondition ?? null,
        suggestedFromIntune: row.suggestedFromIntune,
        handoffComplete: row.acknowledgedAt !== undefined,
        acknowledgedAt: row.acknowledgedAt ?? null,
        returnRequestedAt: row.returnRequestedAt ?? null,
        assetArchived: asset.isArchived,
      });
    }
    const current = history.filter((row) => row.status === "active");
    return {
      person: {
        id: person._id,
        displayName: person.displayName,
        email: person.email ?? null,
        userPrincipalName: person.userPrincipalName ?? null,
        department: person.department ?? null,
        jobTitle: person.jobTitle ?? null,
        lifecycle: person.lifecycle,
        accountEnabled: person.accountEnabled,
      },
      currentAssets: current,
      history,
      capped,
    };
  },
});

/**
 * Flags equipment for return. Does not change asset status, assignee, or archive.
 */
export const setLifecycle = mutation({
  args: {
    userId: v.id("users"),
    lifecycle: personLifecycle,
  },
  handler: async (ctx, args) => {
    const access = await requirePermission(ctx, "assets.assign");
    const person = await requireCompanyDoc(
      await ctx.db.get(args.userId),
      access.company._id,
      "That person was not found.",
    );
    if (person.isArchived) {
      throw itamError("BAD_REQUEST", "Archived people stay in the directory history.");
    }
    const now = Date.now();
    const rows = await ctx.db
      .query("custodyAssignments")
      .withIndex("by_company_and_assignee", (q) =>
        q.eq("tenantId", access.company._id).eq("assigneeId", person._id),
      )
      .take(LIST_CAP);
    let flagged = 0;
    for (const row of rows) {
      if (row.status !== "active") {
        continue;
      }
      if (args.lifecycle === "active") {
        if (row.returnRequestedAt !== undefined) {
          await ctx.db.patch(row._id, { returnRequestedAt: undefined });
        }
        continue;
      }
      flagged += 1;
      if (row.returnRequestedAt === undefined) {
        await ctx.db.patch(row._id, { returnRequestedAt: now });
      }
    }
    await ctx.db.patch(person._id, { lifecycle: args.lifecycle, updatedAt: now });
    await writeAudit(ctx, {
      tenantId: access.company._id,
      actorUserId: access.user._id,
      action: "people.lifecycle_changed",
      entityTable: "users",
      entityId: person._id,
      beforeJson: JSON.stringify({ lifecycle: person.lifecycle }),
      afterJson: JSON.stringify({
        lifecycle: args.lifecycle,
        returnRequested: flagged,
        assetsRetired: 0,
        assetsArchived: 0,
      }),
    });
    return { userId: person._id, lifecycle: args.lifecycle, returnRequested: flagged };
  },
});

async function assignmentCounts(
  ctx: QueryCtx | MutationCtx,
  tenantId: Id<"tenants">,
  userId: Id<"users">,
) {
  const rows = await ctx.db
    .query("custodyAssignments")
    .withIndex("by_company_and_assignee", (q) => q.eq("tenantId", tenantId).eq("assigneeId", userId))
    .take(LIST_CAP);
  let active = 0;
  let returnRequested = 0;
  for (const row of rows) {
    if (row.status !== "active") {
      continue;
    }
    active += 1;
    if (row.returnRequestedAt !== undefined) {
      returnRequested += 1;
    }
  }
  return { active, returnRequested };
}
