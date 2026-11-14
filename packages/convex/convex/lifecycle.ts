/**
 * Onboarding and offboarding checklists (module `lifecycle`). Templates hold
 * the steps; directory sync starts a checklist from an auto-start template
 * when someone joins (after the first full sync) or is disabled or removed.
 * Offboarding checklists track the assets the person still holds and their
 * license seats live, so those tasks tick themselves.
 *
 * Read needs `people.read`; changes need `people.write`.
 */
import {
  LIFECYCLE_STEP_MAX,
  LIFECYCLE_TITLE_MAX,
  checklistProgress,
  isDay,
} from "@itam/shared";
import { v } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel";
import { mutation, query, type MutationCtx, type QueryCtx } from "./_generated/server";
import { writeAudit } from "./lib/audit";
import { itamError } from "./lib/errors";
import { hasFeature, requireFeature } from "./lib/features";
import { heldAssets, heldSeats, openChecklistFor, startChecklist } from "./lib/lifecycle";
import { releaseSeatsForPerson } from "./licenses";

type Reader = QueryCtx | MutationCtx;

const lifecycleKind = v.union(v.literal("onboarding"), v.literal("offboarding"));

function cleanTitle(value: string) {
  const title = value.trim().slice(0, LIFECYCLE_TITLE_MAX);
  if (!title) throw itamError("BAD_REQUEST", "Give the step a title.");
  return title;
}

async function loadChecklist(ctx: Reader, tenantId: Id<"tenants">, checklistId: Id<"lifecycleChecklists">) {
  const checklist = await ctx.db.get(checklistId);
  if (!checklist || checklist.tenantId !== tenantId) throw itamError("NOT_FOUND", "Checklist was not found.");
  return checklist;
}

async function tasksOf(ctx: Reader, checklistId: Id<"lifecycleChecklists">) {
  const rows = await ctx.db
    .query("lifecycleTasks")
    .withIndex("by_checklist", (q) => q.eq("checklistId", checklistId))
    .take(200);
  return rows.sort((left, right) => left.order - right.order);
}

/** Built-in tasks count as done when their live condition holds, or when ticked by hand. */
async function presentTasks(ctx: Reader, checklist: Doc<"lifecycleChecklists">, person: Doc<"directoryPeople"> | null) {
  const rows = await tasksOf(ctx, checklist._id);
  const assets = person && rows.some((row) => row.kind === "return_assets") ? await heldAssets(ctx, person) : [];
  const seats = person && rows.some((row) => row.kind === "free_licenses") ? await heldSeats(ctx, person) : [];
  return rows.map((row) => {
    const live = row.kind === "return_assets" ? assets.length === 0 : row.kind === "free_licenses" ? seats.length === 0 : false;
    return {
      id: row._id,
      kind: row.kind,
      title: row.title,
      description: row.description ?? null,
      done: Boolean(row.doneAt) || live,
      doneAt: row.doneAt ?? null,
      heldAssets: row.kind === "return_assets" ? assets : [],
      heldSeats: row.kind === "free_licenses" ? seats.length : 0,
    };
  });
}

/* --------------------------------- templates --------------------------------- */

export const listTemplates = query({
  args: {},
  handler: async (ctx) => {
    const access = await requireFeature(ctx, "lifecycle", "people.read");
    const rows = [];
    for (const kind of ["onboarding", "offboarding"] as const) {
      rows.push(
        ...(await ctx.db
          .query("lifecycleTemplates")
          .withIndex("by_company_and_kind", (q) => q.eq("tenantId", access.company._id).eq("kind", kind))
          .take(100)),
      );
    }
    return {
      templates: rows
        .filter((row) => !row.isArchived)
        .map((row) => ({ id: row._id, kind: row.kind, name: row.name, steps: row.steps, autoStart: row.autoStart })),
      canManage: access.permissions.includes("people.write"),
    };
  },
});

export const saveTemplate = mutation({
  args: {
    templateId: v.optional(v.id("lifecycleTemplates")),
    kind: lifecycleKind,
    name: v.string(),
    steps: v.array(v.object({ title: v.string(), description: v.optional(v.string()) })),
    autoStart: v.boolean(),
  },
  handler: async (ctx, args) => {
    const access = await requireFeature(ctx, "lifecycle", "people.write");
    const tenantId = access.company._id;
    const name = args.name.trim().slice(0, 120);
    if (!name) throw itamError("BAD_REQUEST", "Give the template a name.");
    if (args.steps.length > LIFECYCLE_STEP_MAX) throw itamError("BAD_REQUEST", `A template has at most ${LIFECYCLE_STEP_MAX} steps.`);
    const steps = args.steps.map((step) => ({
      title: cleanTitle(step.title),
      ...(step.description?.trim() ? { description: step.description.trim().slice(0, 500) } : {}),
    }));
    const now = Date.now();
    let templateId = args.templateId;
    if (templateId) {
      const existing = await ctx.db.get(templateId);
      if (!existing || existing.tenantId !== tenantId) throw itamError("NOT_FOUND", "Template was not found.");
      await ctx.db.patch(templateId, { kind: args.kind, name, steps, autoStart: args.autoStart, updatedAt: now });
    } else {
      templateId = await ctx.db.insert("lifecycleTemplates", {
        tenantId,
        kind: args.kind,
        name,
        steps,
        autoStart: args.autoStart,
        isArchived: false,
        createdAt: now,
        updatedAt: now,
      });
    }
    // One auto-start template per kind, so sync knows which one to use.
    if (args.autoStart) {
      for (const other of await ctx.db
        .query("lifecycleTemplates")
        .withIndex("by_company_and_kind", (q) => q.eq("tenantId", tenantId).eq("kind", args.kind))
        .take(100)) {
        if (other._id !== templateId && other.autoStart) await ctx.db.patch(other._id, { autoStart: false, updatedAt: now });
      }
    }
    await writeAudit(ctx, {
      tenantId,
      actorUserId: access.user._id,
      action: "lifecycle.template_saved",
      entityTable: "lifecycleTemplates",
      entityId: templateId,
      afterJson: JSON.stringify({ kind: args.kind, name, steps: steps.length, autoStart: args.autoStart }),
    });
    return { templateId };
  },
});

export const archiveTemplate = mutation({
  args: { templateId: v.id("lifecycleTemplates") },
  handler: async (ctx, args) => {
    const access = await requireFeature(ctx, "lifecycle", "people.write");
    const template = await ctx.db.get(args.templateId);
    if (!template || template.tenantId !== access.company._id) throw itamError("NOT_FOUND", "Template was not found.");
    await ctx.db.patch(template._id, { isArchived: true, autoStart: false, updatedAt: Date.now() });
    return { ok: true };
  },
});

/* -------------------------------- checklists --------------------------------- */

export const list = query({
  args: { status: v.optional(v.union(v.literal("open"), v.literal("done"), v.literal("cancelled"))) },
  handler: async (ctx, args) => {
    const access = await requireFeature(ctx, "lifecycle", "people.read");
    const tenantId = access.company._id;
    const status = args.status ?? "open";
    const rows = await ctx.db
      .query("lifecycleChecklists")
      .withIndex("by_company_and_status", (q) => q.eq("tenantId", tenantId).eq("status", status))
      .order("desc")
      .take(300);
    const checklists = [];
    for (const row of rows) {
      const person = await ctx.db.get(row.personId);
      const tasks = await presentTasks(ctx, row, person && person.tenantId === tenantId ? person : null);
      const owner = row.ownerUserId ? await ctx.db.get(row.ownerUserId) : null;
      checklists.push({
        id: row._id,
        kind: row.kind,
        personName: row.personName,
        personStatus: person?.status ?? null,
        trigger: row.trigger,
        status: row.status,
        dueDay: row.dueDay ?? null,
        ownerName: owner && owner.tenantId === tenantId ? owner.displayName : null,
        startedAt: row.startedAt,
        progress: checklistProgress(tasks),
      });
    }
    return { checklists, canManage: access.permissions.includes("people.write") };
  },
});

export const get = query({
  args: { checklistId: v.id("lifecycleChecklists") },
  handler: async (ctx, args) => {
    const access = await requireFeature(ctx, "lifecycle", "people.read");
    const tenantId = access.company._id;
    const checklist = await loadChecklist(ctx, tenantId, args.checklistId);
    const person = await ctx.db.get(checklist.personId);
    const own = person && person.tenantId === tenantId ? person : null;
    const tasks = await presentTasks(ctx, checklist, own);
    const owner = checklist.ownerUserId ? await ctx.db.get(checklist.ownerUserId) : null;
    return {
      checklist: {
        id: checklist._id,
        kind: checklist.kind,
        personId: checklist.personId,
        personName: checklist.personName,
        personStatus: own?.status ?? null,
        personEmail: own?.mail ?? own?.userPrincipalName ?? null,
        personTitle: own?.jobTitle ?? null,
        personDepartment: own?.department ?? null,
        status: checklist.status,
        trigger: checklist.trigger,
        dueDay: checklist.dueDay ?? null,
        ownerName: owner && owner.tenantId === tenantId ? owner.displayName : null,
        startedAt: checklist.startedAt,
        closedAt: checklist.closedAt ?? null,
      },
      tasks,
      progress: checklistProgress(tasks),
      licensesOn: hasFeature(access.modules, "licenses"),
      canManage: access.permissions.includes("people.write"),
    };
  },
});

export const start = mutation({
  args: {
    personId: v.id("directoryPeople"),
    kind: lifecycleKind,
    templateId: v.optional(v.id("lifecycleTemplates")),
    dueDay: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const access = await requireFeature(ctx, "lifecycle", "people.write");
    const tenantId = access.company._id;
    const person = await ctx.db.get(args.personId);
    if (!person || person.tenantId !== tenantId) throw itamError("NOT_FOUND", "That person is not in this company.");
    if (await openChecklistFor(ctx, person._id, args.kind)) {
      throw itamError("BAD_REQUEST", `${person.displayName} already has an open ${args.kind} checklist.`);
    }
    let template: Doc<"lifecycleTemplates"> | null = null;
    if (args.templateId) {
      template = await ctx.db.get(args.templateId);
      if (!template || template.tenantId !== tenantId || template.isArchived) throw itamError("NOT_FOUND", "Template was not found.");
      if (template.kind !== args.kind) throw itamError("BAD_REQUEST", "That template is for the other kind of checklist.");
    }
    if (args.dueDay && !isDay(args.dueDay)) throw itamError("BAD_REQUEST", "Due date must be a date.");
    const checklistId = await startChecklist(ctx, {
      person,
      kind: args.kind,
      template,
      trigger: "manual",
      ownerUserId: access.user._id,
      dueDay: args.dueDay || undefined,
      createdByUserId: access.user._id,
      now: Date.now(),
    });
    return { checklistId };
  },
});

async function loadTask(ctx: Reader, tenantId: Id<"tenants">, taskId: Id<"lifecycleTasks">) {
  const task = await ctx.db.get(taskId);
  if (!task || task.tenantId !== tenantId) throw itamError("NOT_FOUND", "Task was not found.");
  const checklist = await loadChecklist(ctx, tenantId, task.checklistId);
  if (checklist.status !== "open") throw itamError("BAD_REQUEST", "This checklist is closed.");
  return { task, checklist };
}

export const setTaskDone = mutation({
  args: { taskId: v.id("lifecycleTasks"), done: v.boolean() },
  handler: async (ctx, args) => {
    const access = await requireFeature(ctx, "lifecycle", "people.write");
    const { task } = await loadTask(ctx, access.company._id, args.taskId);
    await ctx.db.patch(task._id, args.done ? { doneAt: Date.now(), doneByUserId: access.user._id } : { doneAt: undefined, doneByUserId: undefined });
    return { ok: true };
  },
});

export const addTask = mutation({
  args: { checklistId: v.id("lifecycleChecklists"), title: v.string() },
  handler: async (ctx, args) => {
    const access = await requireFeature(ctx, "lifecycle", "people.write");
    const checklist = await loadChecklist(ctx, access.company._id, args.checklistId);
    if (checklist.status !== "open") throw itamError("BAD_REQUEST", "This checklist is closed.");
    const tasks = await tasksOf(ctx, checklist._id);
    if (tasks.length >= 100) throw itamError("BAD_REQUEST", "This checklist has too many tasks.");
    const taskId = await ctx.db.insert("lifecycleTasks", {
      tenantId: checklist.tenantId,
      checklistId: checklist._id,
      order: (tasks.at(-1)?.order ?? -1) + 1,
      kind: "manual",
      title: cleanTitle(args.title),
    });
    return { taskId };
  },
});

/** Frees every license seat the person holds and ticks the task. */
export const freeSeats = mutation({
  args: { checklistId: v.id("lifecycleChecklists") },
  handler: async (ctx, args) => {
    const access = await requireFeature(ctx, "lifecycle", "people.write");
    const tenantId = access.company._id;
    if (!hasFeature(access.modules, "licenses")) throw itamError("BAD_REQUEST", "Software licenses are turned off for this company.");
    const checklist = await loadChecklist(ctx, tenantId, args.checklistId);
    const person = await ctx.db.get(checklist.personId);
    if (!person || person.tenantId !== tenantId) throw itamError("NOT_FOUND", "That person is not in this company.");
    const freed = await releaseSeatsForPerson(ctx, tenantId, { userId: person.userId, personId: person._id });
    const now = Date.now();
    for (const task of await tasksOf(ctx, checklist._id)) {
      if (task.kind === "free_licenses" && !task.doneAt) await ctx.db.patch(task._id, { doneAt: now, doneByUserId: access.user._id });
    }
    await writeAudit(ctx, {
      tenantId,
      actorUserId: access.user._id,
      action: "lifecycle.license_seats_freed",
      entityTable: "lifecycleChecklists",
      entityId: checklist._id,
      afterJson: JSON.stringify({ freed }),
    });
    return { freed };
  },
});

export const close = mutation({
  args: { checklistId: v.id("lifecycleChecklists"), outcome: v.union(v.literal("done"), v.literal("cancelled")) },
  handler: async (ctx, args) => {
    const access = await requireFeature(ctx, "lifecycle", "people.write");
    const tenantId = access.company._id;
    const checklist = await loadChecklist(ctx, tenantId, args.checklistId);
    if (checklist.status !== "open") throw itamError("BAD_REQUEST", "This checklist is already closed.");
    if (args.outcome === "done") {
      const person = await ctx.db.get(checklist.personId);
      const tasks = await presentTasks(ctx, checklist, person && person.tenantId === tenantId ? person : null);
      if (!checklistProgress(tasks).complete) throw itamError("BAD_REQUEST", "Finish every task first, or cancel the checklist.");
    }
    await ctx.db.patch(checklist._id, { status: args.outcome, closedAt: Date.now() });
    await writeAudit(ctx, {
      tenantId,
      actorUserId: access.user._id,
      action: `lifecycle.${checklist.kind}_${args.outcome}`,
      entityTable: "lifecycleChecklists",
      entityId: checklist._id,
    });
    return { ok: true };
  },
});
