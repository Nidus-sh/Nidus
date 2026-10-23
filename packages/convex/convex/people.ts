import { LIST_CAP } from "@itam/shared";
import { query } from "./_generated/server";
import { requirePermission } from "./lib/access";

export const list = query({
  args: {},
  handler: async (ctx) => {
    const access = await requirePermission(ctx, "people.read");
    const rows = await ctx.db
      .query("users")
      .withIndex("by_tenant_and_lifecycle", (q) =>
        q.eq("tenantId", access.company._id).eq("lifecycle", "active"),
      )
      .take(LIST_CAP + 1);
    return {
      people: rows
        .filter((person) => !person.isArchived)
        .slice(0, LIST_CAP)
        .map((person) => ({
        id: person._id,
        displayName: person.displayName,
        email: person.email ?? null,
        department: person.department ?? null,
        jobTitle: person.jobTitle ?? null,
      })),
      capped: rows.length > LIST_CAP,
    };
  },
});
