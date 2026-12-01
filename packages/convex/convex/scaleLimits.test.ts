/**
 * #172: multi-tenant crons page through every company, list pages stay under
 * Convex read limits, and Public API reads don't all write one key row.
 */
import { sha256Hex } from "@itam/shared";
import { describe, expect, test } from "vitest";
import { bootTwoCompanies, makeAsset } from "../test/kit";
import { api, internal } from "./_generated/api";

type T = Awaited<ReturnType<typeof bootTwoCompanies>>["t"];

async function addCompanies(t: T, count: number) {
  await t.run(async (ctx) => {
    for (let index = 0; index < count; index += 1) {
      await ctx.db.insert("tenants", {
        name: `Co ${index}`,
        slug: `co-${index}`,
        brandName: `Co ${index}`,
        primaryColor: "#000000",
        accentColor: "#000000",
        status: index % 10 === 0 ? "suspended" : "active",
        createdAt: 1,
        updatedAt: 1,
      } as never);
    }
  });
}

async function scheduled(t: T, name: string) {
  return await t.run(async (ctx) =>
    (await ctx.db.system.query("_scheduled_functions").collect()).filter((row) => row.name.includes(name)),
  );
}

describe("multi-tenant crons (#172)", () => {
  test("alert evaluation pages through every company, one job each", async () => {
    const { t } = await bootTwoCompanies();
    await addCompanies(t, 70);
    const total = await t.run(async (ctx) => (await ctx.db.query("tenants").collect()).filter((row) => row.status === "active").length);

    let cursor: string | null = null;
    let runs = 0;
    let sum = 0;
    for (;;) {
      const result: { scheduled: number } = await t.mutation(internal.alerts.evaluateAll, { cursor, now: 1 });
      sum += result.scheduled;
      runs += 1;
      const steps = await scheduled(t, "alerts:evaluateAll");
      // Each step that is not the last schedules the next one.
      if (steps.length < runs || runs > 10) break;
      cursor = (steps[runs - 1]!.args[0] as { cursor: string }).cursor;
    }
    expect(runs).toBeGreaterThan(1);
    expect(sum).toBe(total);
    expect((await scheduled(t, "alerts:evaluateCompany")).length).toBe(total);
  });

  test("a cleanup job reschedules itself while a full batch was deleted", async () => {
    const { t } = await bootTwoCompanies();
    await t.run(async (ctx) => {
      for (let index = 0; index < 501; index += 1) {
        await ctx.db.insert("signupRequests", {
          tokenHash: `h${index}`,
          name: "Co",
          slug: `co${index}`,
          ownerName: "Owner",
          email: `o${index}@example.com`,
          passwordHash: "x",
          plan: { kind: "trial" },
          expiresAt: 1,
          createdAt: 1,
        } as never);
      }
    });
    expect(await t.mutation(internal.signup.pruneRequests, {})).toEqual({ removed: 500 });
    expect(await scheduled(t, "signup:pruneRequests")).toHaveLength(1);
    expect(await t.mutation(internal.signup.pruneRequests, {})).toEqual({ removed: 1 });
    expect(await scheduled(t, "signup:pruneRequests")).toHaveLength(1);
  });
});

describe("list pages under read limits (#172)", () => {
  test("status counts skip archived assets", async () => {
    const { t, admin } = await bootTwoCompanies();
    const kept = await makeAsset(admin, "CNT-1");
    const gone = await makeAsset(admin, "CNT-2");
    await t.run(async (ctx) => {
      await ctx.db.patch(gone, { isArchived: true });
    });
    const result = await admin.query(api.assets.statusCounts, {});
    expect(result.counts.in_stock).toBe(1);
    expect(result.capped).toBe(false);
    expect(kept).toBeTruthy();
  });

  test("licenses keep a stored seat count; old rows count their seats until backfilled", async () => {
    const { t, admin, userId } = await bootTwoCompanies(["licenses"]);
    const { licenseId } = await admin.mutation(api.licenses.create, { name: "Office", kind: "saas", autoRenews: false });
    await admin.mutation(api.licenses.assignSeat, { licenseId, userId: await userId("ba-tech") });
    const assetId = await makeAsset(admin, "SEAT-1");
    await admin.mutation(api.licenses.assignSeat, { licenseId, assetId });
    expect((await t.run(async (ctx) => await ctx.db.get(licenseId)))?.seatsUsed).toBe(2);

    const detail = await admin.query(api.licenses.get, { licenseId });
    await admin.mutation(api.licenses.releaseSeat, { seatId: detail.seats[0]!.id });
    expect((await t.run(async (ctx) => await ctx.db.get(licenseId)))?.seatsUsed).toBe(1);

    // An old row without the field.
    const tenantId = (await t.run(async (ctx) => await ctx.db.get(licenseId)))!.tenantId;
    const oldId = await t.run(async (ctx) => {
      const id = await ctx.db.insert("softwareLicenses", {
        tenantId,
        name: "Legacy",
        kind: "perpetual",
        autoRenews: false,
        isArchived: false,
        createdAt: 1,
        updatedAt: 1,
      });
      for (const name of ["A", "B", "C"]) await ctx.db.insert("licenseSeats", { tenantId, licenseId: id, holderName: name, assignedAt: 1 });
      return id;
    });
    const listed = await admin.query(api.licenses.list, {});
    expect(listed.licenses.find((row) => row.id === oldId)).toMatchObject({ seatsUsed: 3 });
    expect(listed.licenses.find((row) => row.id === licenseId)).toMatchObject({ seatsUsed: 1 });

    expect(await t.mutation(internal.licenses.backfillSeatsUsed, {})).toEqual({ filled: 1 });
    expect((await t.run(async (ctx) => await ctx.db.get(oldId)))?.seatsUsed).toBe(3);
  });

  test("contracts keep a stored asset count, and deleting an asset lowers it", async () => {
    const { t, admin } = await bootTwoCompanies(["contracts"]);
    const { contractId } = await admin.mutation(api.contracts.create, { name: "Care", kind: "support", autoRenews: false });
    const a1 = await makeAsset(admin, "CON-1");
    const a2 = await makeAsset(admin, "CON-2");
    await admin.mutation(api.contracts.addAssets, { contractId, assetIds: [a1, a2] });
    expect((await t.run(async (ctx) => await ctx.db.get(contractId)))?.assetCount).toBe(2);

    const detail = await admin.query(api.contracts.get, { contractId });
    await admin.mutation(api.contracts.removeAsset, { linkId: detail.assets[0]!.linkId });
    expect((await admin.query(api.contracts.list, {})).contracts[0]).toMatchObject({ coveredAssets: 1 });

    await t.run(async (ctx) => {
      await ctx.db.patch(contractId, { assetCount: undefined });
    });
    expect(await t.mutation(internal.contracts.backfillAssetCount, {})).toEqual({ filled: 1 });
    expect((await t.run(async (ctx) => await ctx.db.get(contractId)))?.assetCount).toBe(1);
  });
});

describe("Public API key checks (#172)", () => {
  test("lastUsedAt is written at most once a minute", async () => {
    const { t, admin } = await bootTwoCompanies(["api"]);
    const { key, keyId } = await admin.mutation(api.publicApi.createKey, { name: "Script", scopes: ["assets.read"] });
    const keyHash = await sha256Hex(new TextEncoder().encode(key));
    await t.mutation(internal.publicApi.authorize, { keyHash });
    const first = (await t.run(async (ctx) => await ctx.db.get(keyId)))?.lastUsedAt;
    expect(first).toBeTypeOf("number");
    await t.mutation(internal.publicApi.authorize, { keyHash });
    expect((await t.run(async (ctx) => await ctx.db.get(keyId)))?.lastUsedAt).toBe(first);
  });
});
