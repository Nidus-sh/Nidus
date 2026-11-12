/**
 * Approvals queue (#91): trips and time entries waiting for an approver.
 * Needs the Approvals module and timesheets.approve.
 */
import { v } from "convex/values";
import { query } from "./_generated/server";
import { canManageEntries } from "./lib/entries";
import { itamError } from "./lib/errors";
import { assertFeature, hasFeature, requireFeature } from "./lib/features";
import { describeTrips } from "./mileage";
import { describeEntries } from "./timeEntries";

export const queue = query({
  args: { status: v.optional(v.union(v.literal("submitted"), v.literal("approved"))) },
  handler: async (ctx, args) => {
    const access = await requireFeature(ctx, "approvals", "timesheets.approve");
    if (!canManageEntries(access)) throw itamError("FORBIDDEN", "Missing permission timesheets.approve.");
    assertFeature(access.modules, "approvals");
    const tenantId = access.company._id;
    const status = args.status ?? "submitted";
    const trips = hasFeature(access.modules, "mileage")
      ? await describeTrips(
          ctx,
          tenantId,
          await ctx.db
            .query("mileageTrips")
            .withIndex("by_company_status_day", (q) => q.eq("tenantId", tenantId).eq("status", status))
            .order("desc")
            .take(300),
        )
      : null;
    const entries = hasFeature(access.modules, "timeLog")
      ? await describeEntries(
          ctx,
          tenantId,
          await ctx.db
            .query("timeEntries")
            .withIndex("by_company_status_day", (q) => q.eq("tenantId", tenantId).eq("status", status))
            .order("desc")
            .take(300),
          access,
        )
      : null;
    return { trips, entries, unit: access.modules.distanceUnit };
  },
});

/** Count of entries waiting, for the nav badge. Zero when the caller cannot approve. */
export const waiting = query({
  args: {},
  handler: async (ctx) => {
    const access = await requireFeature(ctx, "approvals").catch(() => null);
    if (!access || !canManageEntries(access)) return { count: 0 };
    const tenantId = access.company._id;
    let count = 0;
    if (hasFeature(access.modules, "mileage")) {
      count += (
        await ctx.db
          .query("mileageTrips")
          .withIndex("by_company_status_day", (q) => q.eq("tenantId", tenantId).eq("status", "submitted"))
          .take(100)
      ).length;
    }
    if (hasFeature(access.modules, "timeLog")) {
      count += (
        await ctx.db
          .query("timeEntries")
          .withIndex("by_company_status_day", (q) => q.eq("tenantId", tenantId).eq("status", "submitted"))
          .take(100)
      ).length;
    }
    return { count };
  },
});
