import { describe, expect, test } from "vitest";
import { bootTwoCompanies, makeAsset } from "../test/kit";
import { api } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { markDeparted } from "./lib/directoryPeople";

async function addPerson(t: Awaited<ReturnType<typeof bootTwoCompanies>>["t"], tenantId: Id<"tenants">, name: string) {
  return await t.run(async (ctx) =>
    ctx.db.insert("directoryPeople", {
      tenantId,
      entraObjectId: `oid-${name}`,
      displayName: name,
      accountEnabled: true,
      userType: "Member",
      status: "active",
      excluded: false,
      lastSyncedAt: Date.now(),
      directoryValues: {},
      overrides: {},
      createdAt: Date.now(),
      updatedAt: Date.now(),
    }),
  );
}

describe("onboarding and offboarding", () => {
  test("a leaver gets an offboarding checklist that tracks assets and seats", async () => {
    const { t, admin, viewer, other, userId } = await bootTwoCompanies(["lifecycle", "licenses"]);
    const adminId = await userId("ba-admin");
    const tenantId = await t.run(async (ctx) => (await ctx.db.get(adminId))!.tenantId);
    const personId = await addPerson(t, tenantId, "Lee Leaver");

    // No auto-start template yet: leaving starts nothing.
    await expect(viewer.mutation(api.lifecycle.saveTemplate, { kind: "offboarding", name: "X", steps: [], autoStart: true })).rejects.toThrow();
    await admin.mutation(api.lifecycle.saveTemplate, {
      kind: "offboarding",
      name: "Standard leaver",
      steps: [{ title: "Disable the badge" }, { title: "Wipe the phone", description: "Intune retire" }],
      autoStart: true,
    });

    const assetId = await makeAsset(admin, "OFF-1");
    await admin.mutation(api.custody.assign, { assetId, assigneePersonId: personId });
    const { licenseId } = await admin.mutation(api.licenses.create, { name: "Figma", kind: "saas", autoRenews: true });
    await admin.mutation(api.licenses.assignSeat, { licenseId, personId });

    await t.run(async (ctx) => {
      const person = (await ctx.db.get(personId))!;
      await markDeparted(ctx, person, Date.now());
    });
    const open = await viewer.query(api.lifecycle.list, {});
    expect(open.checklists).toHaveLength(1);
    expect(open.checklists[0]).toMatchObject({ kind: "offboarding", personName: "Lee Leaver", trigger: "directory", progress: { done: 0, total: 5 } });

    const checklistId = open.checklists[0]!.id;
    const detail = await admin.query(api.lifecycle.get, { checklistId });
    expect(detail.tasks.map((task) => task.kind)).toEqual(["return_assets", "return_receipt", "free_licenses", "manual", "manual"]);
    expect(detail.tasks[0]!.heldAssets.map((asset) => asset.assetTag)).toEqual(["OFF-1"]);
    expect(detail.tasks[2]!.heldSeats).toBe(1);
    await expect(admin.mutation(api.lifecycle.close, { checklistId, outcome: "done" })).rejects.toThrow(/Finish every task/);

    // Returning the asset and freeing seats tick the built-in tasks.
    await expect(admin.mutation(api.lifecycle.issueReturnReceipt, { checklistId, sendEmail: false })).rejects.toThrow(/Nothing has been returned/);
    await admin.mutation(api.custody.returnToStock, { assetId });
    const receipt = await admin.mutation(api.lifecycle.issueReturnReceipt, { checklistId, sendEmail: true });
    expect(receipt.number).toMatch(/^RR-[0-9A-F]{8}$/);
    // The leaver has no email address on file, so nothing is sent.
    expect(receipt.emailed).toBe(false);
    const withReceipt = await admin.query(api.lifecycle.get, { checklistId });
    expect(withReceipt.receipts[0]!.items.map((item) => item.assetTag)).toEqual(["OFF-1"]);
    expect(withReceipt.tasks.find((task) => task.kind === "return_receipt")!.done).toBe(true);
    expect(await admin.mutation(api.lifecycle.freeSeats, { checklistId })).toEqual({ freed: 1 });
    for (const task of (await admin.query(api.lifecycle.get, { checklistId })).tasks.filter((row) => row.kind === "manual")) {
      await admin.mutation(api.lifecycle.setTaskDone, { taskId: task.id, done: true });
    }
    const finished = await admin.query(api.lifecycle.get, { checklistId });
    expect(finished.progress).toMatchObject({ done: 5, total: 5, complete: true });
    await admin.mutation(api.lifecycle.close, { checklistId, outcome: "done" });
    expect((await admin.query(api.lifecycle.list, {})).checklists).toHaveLength(0);
    expect((await admin.query(api.lifecycle.list, { status: "done" })).checklists).toHaveLength(1);

    // Another company cannot see or change it.
    await expect(other.query(api.lifecycle.get, { checklistId })).rejects.toThrow();
  });

  test("manual start, one open checklist per kind, templates must match the kind", async () => {
    const { t, admin, userId } = await bootTwoCompanies(["lifecycle"]);
    const adminId = await userId("ba-admin");
    const tenantId = await t.run(async (ctx) => (await ctx.db.get(adminId))!.tenantId);
    const personId = await addPerson(t, tenantId, "Nia New");
    const { templateId } = await admin.mutation(api.lifecycle.saveTemplate, {
      kind: "onboarding",
      name: "New starter",
      steps: [{ title: "Order a laptop" }],
      autoStart: false,
    });
    await expect(admin.mutation(api.lifecycle.start, { personId, kind: "offboarding", templateId })).rejects.toThrow(/other kind/);
    const { checklistId } = await admin.mutation(api.lifecycle.start, { personId, kind: "onboarding", templateId, dueDay: "2027-01-04" });
    await expect(admin.mutation(api.lifecycle.start, { personId, kind: "onboarding" })).rejects.toThrow(/already has an open/);
    await admin.mutation(api.lifecycle.addTask, { checklistId, title: "Add to the Teams channel" });
    const detail = await admin.query(api.lifecycle.get, { checklistId });
    expect(detail.tasks.map((task) => task.title)).toEqual(["Order a laptop", "Add to the Teams channel"]);
    await admin.mutation(api.lifecycle.close, { checklistId, outcome: "cancelled" });
    await expect(admin.mutation(api.lifecycle.addTask, { checklistId, title: "late" })).rejects.toThrow(/closed/);
  });

  test("module off: nothing starts and nothing is readable", async () => {
    const { t, admin, userId } = await bootTwoCompanies();
    const adminId = await userId("ba-admin");
    const tenantId = await t.run(async (ctx) => (await ctx.db.get(adminId))!.tenantId);
    const personId = await addPerson(t, tenantId, "Ola Off");
    await t.run(async (ctx) => {
      await markDeparted(ctx, (await ctx.db.get(personId))!, Date.now());
    });
    await expect(admin.query(api.lifecycle.list, {})).rejects.toThrow(/turned off/i);
    expect(await t.run(async (ctx) => (await ctx.db.query("lifecycleChecklists").collect()).length)).toBe(0);
  });
});
