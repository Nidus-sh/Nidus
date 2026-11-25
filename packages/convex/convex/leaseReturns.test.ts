import { describe, expect, test } from "vitest";
import { bootTwoCompanies, makeAsset } from "../test/kit";
import { api, internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";

function addDays(days: number) {
  return new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);
}

describe("lease returns", () => {
  test("return to lessor retires leased gear, can be undone, and stays in the company", async () => {
    const { t, admin, viewer, other } = await bootTwoCompanies(["contracts"]);
    const owned = await makeAsset(admin, "OW-1");
    const leased = await makeAsset(admin, "LS-1");
    await t.run(async (ctx) => ctx.db.patch(leased, { ownership: "leased" }));
    const { contractId } = await admin.mutation(api.contracts.create, {
      name: "Copier lease",
      vendor: "Acme Leasing",
      kind: "lease",
      autoRenews: false,
    });
    await admin.mutation(api.contracts.addAssets, { contractId, assetIds: [leased] });

    expect(await admin.query(api.leaseReturns.forAsset, { assetId: owned })).toMatchObject({ canReturn: false, returned: null });
    expect(await admin.query(api.leaseReturns.forAsset, { assetId: leased })).toMatchObject({
      canReturn: true,
      lease: { name: "Copier lease", vendor: "Acme Leasing" },
    });
    expect((await viewer.query(api.leaseReturns.forAsset, { assetId: leased })).canReturn).toBe(false);
    await expect(other.query(api.leaseReturns.forAsset, { assetId: leased })).rejects.toThrow(/not found/);

    const base = { returnedDay: addDays(0), wipeMethod: "nist_purge" as const };
    await expect(admin.mutation(api.leaseReturns.returnToLessor, { assetId: owned, ...base })).rejects.toThrow(/Only leased or rented/);
    await expect(viewer.mutation(api.leaseReturns.returnToLessor, { assetId: leased, ...base })).rejects.toThrow();
    await expect(
      admin.mutation(api.leaseReturns.returnToLessor, { assetId: leased, returnedDay: addDays(0), wipeMethod: "none" }),
    ).rejects.toThrow(/without a data wipe/);
    await expect(
      admin.mutation(api.leaseReturns.returnToLessor, { assetId: leased, ...base, returnedDay: "soon" }),
    ).rejects.toThrow(/date/);

    await admin.mutation(api.leaseReturns.returnToLessor, {
      assetId: leased,
      ...base,
      lessor: " Acme Leasing ",
      wipeCertificateRef: "WIPE-9",
      notes: "RA 4471, UPS 1Z999",
    });
    expect((await admin.query(api.assets.get, { assetId: leased }))?.status).toBe("retired");
    expect(await admin.query(api.leaseReturns.forAsset, { assetId: leased })).toMatchObject({
      canReturn: false,
      canUndo: true,
      returned: { lessor: "Acme Leasing", wipeMethod: "nist_purge", wipeCertificateRef: "WIPE-9", notes: "RA 4471, UPS 1Z999" },
    });
    await expect(admin.mutation(api.leaseReturns.returnToLessor, { assetId: leased, ...base })).rejects.toThrow(/already left/);
    await expect(other.mutation(api.leaseReturns.undoReturn, { assetId: leased })).rejects.toThrow(/not found/);

    const audits = await t.run(async (ctx) =>
      (await ctx.db.query("auditEvents").collect()).filter((row) => row.entityId === leased).map((row) => row.action),
    );
    expect(audits).toContain("asset.returned_to_lessor");

    await admin.mutation(api.leaseReturns.undoReturn, { assetId: leased });
    expect((await admin.query(api.assets.get, { assetId: leased }))?.status).toBe("in_stock");
    expect(await admin.query(api.leaseReturns.forAsset, { assetId: leased })).toMatchObject({ canReturn: true, returned: null });
    await expect(admin.mutation(api.leaseReturns.undoReturn, { assetId: leased })).rejects.toThrow(/no return to undo/);
  });

  test("a lease nearing its decision lists the assets still on it", async () => {
    const { t, admin } = await bootTwoCompanies(["contracts"]);
    const tags = ["LS-3", "LS-1", "LS-2", "LS-4", "LS-5"];
    const ids: Id<"assets">[] = [];
    for (const tag of tags) ids.push(await makeAsset(admin, tag));
    const { contractId } = await admin.mutation(api.contracts.create, {
      name: "Copier lease",
      kind: "lease",
      endDay: addDays(20),
      autoRenews: false,
    });
    await admin.mutation(api.contracts.addAssets, { contractId, assetIds: ids });
    // LS-5 already went back.
    await t.run(async (ctx) => ctx.db.patch(ids[4]!, { status: "retired" }));

    const tenantId = await t.run(async (ctx) => (await ctx.db.get(contractId))!.tenantId);
    await t.mutation(internal.alerts.evaluateCompany, { tenantId, now: Date.now() });
    const bodies = await t.run(async (ctx) =>
      (await ctx.db.query("notifications").collect()).map((row) => row.body).filter((body) => body.includes("Copier lease")),
    );
    expect(bodies.length).toBeGreaterThan(0);
    expect(bodies[0]).toContain(`Copier lease (return or buy out LS-1, LS-2, LS-3 and 1 more by ${addDays(20)})`);
  });
});
