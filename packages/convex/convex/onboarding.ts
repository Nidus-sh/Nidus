/**
 * The getting started checklist a self-service company sees on its
 * dashboard (#99): add a location, set up categories (from a template), add
 * an asset, invite a teammate. Shown to
 * admins while `tenants.onboardingOpen` is set, until dismissed.
 */
import { v } from "convex/values";
import { mutation, query } from "./_generated/server";
import { requireActor, requirePermission } from "./lib/access";
import { writeAudit } from "./lib/audit";

const step = v.object({
  key: v.union(v.literal("location"), v.literal("category"), v.literal("asset"), v.literal("teammate")),
  done: v.boolean(),
});

export const checklist = query({
  args: {},
  returns: v.union(v.null(), v.object({ steps: v.array(step), allDone: v.boolean() })),
  handler: async (ctx) => {
    const access = await requireActor(ctx).catch(() => null);
    if (!access || !access.permissions.includes("admin.access") || !access.company.onboardingOpen) return null;
    const tenantId = access.company._id;
    const location = await ctx.db
      .query("locations")
      .withIndex("by_company_and_archived", (q) => q.eq("tenantId", tenantId).eq("isArchived", false))
      .first();
    const category = await ctx.db
      .query("categories")
      .withIndex("by_company_and_archived", (q) => q.eq("tenantId", tenantId).eq("isArchived", false))
      .first();
    const asset = await ctx.db
      .query("assets")
      .withIndex("by_company_and_archived", (q) => q.eq("tenantId", tenantId).eq("isArchived", false))
      .first();
    const people = await ctx.db
      .query("users")
      .withIndex("by_tenant_archived_and_lifecycle", (q) => q.eq("tenantId", tenantId).eq("isArchived", false))
      .take(2);
    const steps = [
      { key: "location" as const, done: Boolean(location) },
      { key: "category" as const, done: Boolean(category) },
      { key: "asset" as const, done: Boolean(asset) },
      { key: "teammate" as const, done: people.length > 1 },
    ];
    return { steps, allDone: steps.every((row) => row.done) };
  },
});

export const dismiss = mutation({
  args: {},
  returns: v.null(),
  handler: async (ctx) => {
    const access = await requirePermission(ctx, "admin.access");
    if (!access.company.onboardingOpen) return null;
    await ctx.db.patch(access.company._id, { onboardingOpen: false, updatedAt: Date.now() });
    await writeAudit(ctx, {
      tenantId: access.company._id,
      actorUserId: access.user._id,
      action: "tenant.onboarding_dismissed",
      entityTable: "tenants",
      entityId: access.company._id,
    });
    return null;
  },
});
