import { contractDecisionDay, contractState, isoWeekKey } from "@itam/shared";
import { describe, expect, test } from "vitest";
import { bootTwoCompanies, makeAsset } from "../test/kit";
import { api, internal } from "./_generated/api";

function addDays(days: number) {
  return new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);
}

describe("contract helpers", () => {
  test("decision day, state and week key", () => {
    expect(contractDecisionDay("2027-03-31", 60)).toBe("2027-01-30");
    expect(contractState({ endDay: "2027-03-31", noticeDays: 60 }, "2027-01-10")).toBe("decide_soon");
    expect(contractState({ endDay: "2027-03-31", noticeDays: 60 }, "2027-02-10")).toBe("decision_passed");
    expect(contractState({ endDay: "2027-03-31" }, "2027-04-01")).toBe("ended");
    expect(contractState({ endDay: "2028-03-31" }, "2027-01-10")).toBe("active");
    expect(contractState({}, "2027-01-10")).toBe("no_end");
    expect(isoWeekKey(Date.parse("2026-11-14T12:00:00Z"))).toBe("2026-W46");
    expect(isoWeekKey(Date.parse("2027-01-01T12:00:00Z"))).toBe("2026-W53");
  });
});

describe("contracts", () => {
  test("covered assets, isolation, and the renewals alert", async () => {
    const { t, admin, viewer, other } = await bootTwoCompanies(["contracts", "licenses"]);
    const { contractId } = await admin.mutation(api.contracts.create, {
      name: "Dell ProSupport",
      vendor: "Dell",
      kind: "support",
      reference: "PS-1234",
      startDay: addDays(-300),
      endDay: addDays(70),
      noticeDays: 60,
      autoRenews: false,
    });
    await expect(viewer.mutation(api.contracts.create, { name: "X", kind: "other", autoRenews: false })).rejects.toThrow();
    const a1 = await makeAsset(admin, "CT-1");
    const a2 = await makeAsset(admin, "CT-2");
    expect(await admin.mutation(api.contracts.addAssets, { contractId, assetIds: [a1, a2, a1] })).toEqual({ added: 2 });
    expect(await admin.mutation(api.contracts.addAssets, { contractId, assetIds: [a1] })).toEqual({ added: 0 });

    const listed = await viewer.query(api.contracts.list, {});
    expect(listed.contracts[0]).toMatchObject({ coveredAssets: 2, state: "decide_soon", daysToDecision: 10 });
    expect(listed.totals.decideSoon).toBe(1);
    expect((await viewer.query(api.contracts.forAsset, { assetId: a1 })).contracts.map((row) => row.name)).toEqual(["Dell ProSupport"]);

    const detail = await admin.query(api.contracts.get, { contractId });
    expect(detail.assets.map((row) => row.assetTag)).toEqual(["CT-1", "CT-2"]);
    await admin.mutation(api.contracts.removeAsset, { linkId: detail.assets[0]!.linkId });
    expect((await admin.query(api.contracts.get, { contractId })).assets).toHaveLength(1);

    await expect(other.query(api.contracts.get, { contractId })).rejects.toThrow();
    await expect(other.mutation(api.contracts.addAssets, { contractId, assetIds: [] })).rejects.toThrow();
    const otherAsset = await makeAsset(other, "NW-1").catch(() => null);
    if (otherAsset) await expect(admin.mutation(api.contracts.addAssets, { contractId, assetIds: [otherAsset] })).rejects.toThrow(/not in this company/);

    // One weekly digest lists the contract.
    const tenantId = await t.run(async (ctx) => (await ctx.db.get(contractId))!.tenantId);
    await t.mutation(internal.alerts.evaluateCompany, { tenantId, now: Date.now() });
    await t.mutation(internal.alerts.evaluateCompany, { tenantId, now: Date.now() });
    const notes = await t.run(async (ctx) =>
      (await ctx.db.query("notifications").collect()).filter((row) => row.body.includes("Dell ProSupport")),
    );
    const perUser = new Map<string, number>();
    for (const note of notes) perUser.set(note.userId, (perUser.get(note.userId) ?? 0) + 1);
    expect(notes.length).toBeGreaterThan(0);
    expect([...perUser.values()].every((count) => count === 1)).toBe(true);
  });

  test("validation", async () => {
    const { admin } = await bootTwoCompanies(["contracts"]);
    await expect(admin.mutation(api.contracts.create, { name: "A", kind: "lease", startDay: "2027-01-02", endDay: "2027-01-01", autoRenews: false })).rejects.toThrow(/before the start/);
    await expect(admin.mutation(api.contracts.create, { name: "A", kind: "lease", noticeDays: 400, autoRenews: false })).rejects.toThrow(/Notice/);
    await expect(admin.query(api.contracts.list, {})).resolves.toMatchObject({ contracts: [] });
  });
});
