/// <reference types="vite/client" />
import { assetLabelPayload } from "@itam/shared";
import { convexTest } from "convex-test";
import { describe, expect, test } from "vitest";
import { api, internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { intuneTagBase, suffixedTag } from "./lib/assetTags";
import { parseIntunePage } from "./lib/discoveryFetch";
import schema from "./schema";

const modules = import.meta.glob([
  "./**/*.ts",
  "!./**/*.test.ts",
  "!./auth.ts",
  "!./auth.config.ts",
  "!./convex.config.ts",
  "!./http.ts",
  "!./entra.ts",
]);

const TENANT_A = "11111111-1111-4111-8111-111111111111";
const ADMIN_GROUP = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const VIEWER_GROUP = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const ADMIN_OID = "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee";
const VIEWER_OID = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";

async function boot() {
  process.env.MICROSOFT_TENANT_ID = TENANT_A;
  process.env.ITAM_BOOTSTRAP_ADMIN_GROUP_ID = ADMIN_GROUP;
  process.env.ITAM_SIGNUP_ENABLED = "true";
  delete process.env.ITAM_DISCOVERY_DRY_RUN;
  delete process.env.ITAM_LOCAL_DEV_BYPASS;
  const t = convexTest(schema, modules);
  await t.mutation(api.authz.ensureSystemRoles, {});
  await t.mutation(internal.authz.applyDirectorySync, {
    betterAuthUserId: "ba-admin",
    entraObjectId: ADMIN_OID,
    entraTenantId: TENANT_A,
    displayName: "Ada Admin",
    groupIds: [ADMIN_GROUP],
    source: "graph",
  });
  const admin = t.withIdentity({ subject: "ba-admin" });
  const access = await admin.query(api.authz.getMyAccess, {});
  const tenantId = access.company?.id as Id<"tenants"> | undefined;
  if (!tenantId) {
    throw new Error("missing company");
  }
  const { categoryId } = await admin.mutation(api.categories.create, { name: "Laptops", kind: "asset" });
  return { t, admin, tenantId, categoryId };
}

type Booted = Awaited<ReturnType<typeof boot>>;

async function makeAsset(booted: Booted, assetTag: string, name = `Laptop ${assetTag}`, serial?: string) {
  const { assetId } = await booted.admin.mutation(api.assets.create, {
    assetTag,
    categoryId: booted.categoryId,
    name,
    condition: "good",
    status: "in_stock",
    serials: [{ serialRaw: serial ?? `SN-${assetTag}`, isPrimary: true }],
    customFields: [],
  });
  return assetId;
}

async function viewer(booted: Booted) {
  await booted.admin.mutation(api.authz.upsertGroupMapping, {
    entraGroupObjectId: VIEWER_GROUP,
    roleKey: "viewer",
    displayLabel: "IT viewers",
  });
  await booted.t.mutation(internal.authz.applyDirectorySync, {
    betterAuthUserId: "ba-viewer",
    entraObjectId: VIEWER_OID,
    entraTenantId: TENANT_A,
    displayName: "Vera Viewer",
    groupIds: [VIEWER_GROUP],
    source: "token",
  });
  return booted.t.withIdentity({ subject: "ba-viewer" });
}

async function scanAssetIds(booted: Booted, code: string) {
  const { matches: hits } = await booted.admin.query(api.scan.identify, { code });
  return hits.filter((hit) => hit.kind === "asset").map((hit) => (hit as { assetId: Id<"assets"> }).assetId);
}

async function syncGraph(booted: Booted, rows: Array<Record<string, unknown>>, seenAt = Date.now()) {
  const { devices } = parseIntunePage({ value: rows });
  return booted.t.mutation(internal.discovery.applySyncBatch, {
    tenantId: booted.tenantId,
    provider: "intune",
    seenAt,
    devices,
  });
}

async function approveCreate(booted: Booted, externalId: string, assetTag?: string) {
  const queue = await booted.admin.query(api.discovery.queue, { bucket: "new" });
  const candidate = queue.candidates.find((row) => row.externalId === externalId);
  if (!candidate) {
    throw new Error(`missing candidate ${externalId}`);
  }
  const created = await booted.admin.mutation(api.discovery.decide, {
    candidateId: candidate.id,
    decision: "approve_create",
    categoryId: booted.categoryId,
    ...(assetTag ? { assetTag } : {}),
  });
  return created.assetId!;
}

async function tagOf(booted: Booted, assetId: Id<"assets">) {
  return (await booted.admin.query(api.assets.get, { assetId })).assetTag;
}

const LAPTOP = {
  id: "intune-1",
  deviceName: "lt-krofnrkan",
  managedDeviceName: "kroff_Windows_1/2/2026_9:00 AM",
  userDisplayName: "Kim Roff",
  serialNumber: "SN-KROF-1",
  manufacturer: "Dell Inc.",
  model: "Latitude 7440",
};

describe("assets.updateTag", () => {
  test("needs assets.write", async () => {
    const booted = await boot();
    const assetId = await makeAsset(booted, "LAPTOP-1");
    const vera = await viewer(booted);
    await expect(vera.mutation(api.assets.updateTag, { assetId, assetTag: "LAPTOP-9" })).rejects.toThrow(
      /Missing permission/,
    );
    await expect(booted.t.mutation(api.assets.updateTag, { assetId, assetTag: "LAPTOP-9" })).rejects.toThrow(
      /Sign in required/,
    );
    expect(await tagOf(booted, assetId)).toBe("LAPTOP-1");
  });

  test("trims, uppercases, and rejects blank, too long, or bad characters", async () => {
    const booted = await boot();
    const assetId = await makeAsset(booted, "LAPTOP-1");
    for (const [raw, message] of [
      ["   ", /Enter an asset tag/],
      ["A".repeat(41), /40 characters or fewer/],
      ["bad*tag", /letters, numbers/],
    ] as const) {
      await expect(booted.admin.mutation(api.assets.updateTag, { assetId, assetTag: raw })).rejects.toThrow(message);
    }
    const result = await booted.admin.mutation(api.assets.updateTag, { assetId, assetTag: "  lt-krofnrkan " });
    expect(result).toMatchObject({ assetTag: "LT-KROFNRKAN", changed: true, previousTag: "LAPTOP-1" });
    expect(await tagOf(booted, assetId)).toBe("LT-KROFNRKAN");
    // Same tag again is a no-op, no second audit row.
    const again = await booted.admin.mutation(api.assets.updateTag, { assetId, assetTag: "LT-KROFNRKAN" });
    expect(again.changed).toBe(false);
    const audits = await booted.t.run((ctx) => ctx.db.query("auditEvents").collect());
    expect(audits.filter((row) => row.action === "asset.tag_changed")).toHaveLength(1);
  });

  test("a tag another asset uses, in any case, is a clear conflict", async () => {
    const booted = await boot();
    const first = await makeAsset(booted, "LAPTOP-1", "Front desk laptop");
    const second = await makeAsset(booted, "LAPTOP-2");
    const error = await booted.admin
      .mutation(api.assets.updateTag, { assetId: second, assetTag: "laptop-1" })
      .catch((caught: unknown) => caught);
    expect(String((error as { data?: { message?: string } }).data?.message)).toMatch(
      /LAPTOP-1 is already used by "Front desk laptop"/,
    );
    expect((error as { data?: { code?: string } }).data?.code).toBe("CONFLICT");
    expect(await tagOf(booted, second)).toBe("LAPTOP-2");
    expect(await tagOf(booted, first)).toBe("LAPTOP-1");
  });

  test("writes asset.tag_changed with the old and new tag", async () => {
    const booted = await boot();
    const assetId = await makeAsset(booted, "LAPTOP-1");
    await booted.admin.mutation(api.assets.updateTag, { assetId, assetTag: "LT-KROFNRKAN" });
    const audit = await booted.t.run((ctx) =>
      ctx.db
        .query("auditEvents")
        .filter((q) => q.eq(q.field("action"), "asset.tag_changed"))
        .first(),
    );
    expect(audit?.entityId).toBe(assetId);
    expect(JSON.parse(audit?.beforeJson ?? "{}")).toEqual({ assetTag: "LAPTOP-1" });
    expect(JSON.parse(audit?.afterJson ?? "{}")).toEqual({ assetTag: "LT-KROFNRKAN" });
    expect(audit?.actorUserId).toBeDefined();
  });

  test("old and new tag both scan to the asset; the old tag stays reserved", async () => {
    const booted = await boot();
    const assetId = await makeAsset(booted, "LAPTOP-1");
    await booted.admin.mutation(api.assets.updateTag, { assetId, assetTag: "LT-KROFNRKAN" });
    expect(await scanAssetIds(booted, "LT-KROFNRKAN")).toEqual([assetId]);
    expect(await scanAssetIds(booted, "lt-krofnrkan")).toEqual([assetId]);
    // A label printed before the rename.
    expect(await scanAssetIds(booted, assetLabelPayload("LAPTOP-1"))).toEqual([assetId]);
    expect((await booted.admin.query(api.assets.getByTag, { assetTag: "LAPTOP-1" }))?.id ?? null).not.toBeNull();
    const detail = await booted.admin.query(api.assets.get, { assetId });
    expect(detail.previousTags.map((row) => row.tag)).toEqual(["LAPTOP-1"]);
    // The search box finds it by the old tag too.
    const found = await booted.admin.query(api.assets.search, { query: "LAPTOP-1" });
    expect(found.assets.map((row) => row.id)).toContain(assetId);

    // Nobody else can take the old tag: its labels still point here.
    const other = await makeAsset(booted, "LAPTOP-2");
    await expect(booted.admin.mutation(api.assets.updateTag, { assetId: other, assetTag: "LAPTOP-1" })).rejects.toThrow(
      /was used by .{0,2}Laptop LAPTOP-1.{0,2} before/,
    );
    await expect(makeAsset(booted, "LAPTOP-1", "New laptop", "SN-NEW")).rejects.toThrow(/before/);

    // The asset itself may take its old tag back.
    await booted.admin.mutation(api.assets.updateTag, { assetId, assetTag: "LAPTOP-1" });
    expect(await tagOf(booted, assetId)).toBe("LAPTOP-1");
    const back = await booted.admin.query(api.assets.get, { assetId });
    expect(back.previousTags.map((row) => row.tag)).toEqual(["LT-KROFNRKAN"]);
    expect(await scanAssetIds(booted, "LT-KROFNRKAN")).toEqual([assetId]);
  });

  test("works while assigned, not while archived; delete releases old tags", async () => {
    const booted = await boot();
    const assetId = await makeAsset(booted, "LAPTOP-1");
    await booted.t.run((ctx) => ctx.db.patch(assetId, { status: "assigned" }));
    await booted.admin.mutation(api.assets.updateTag, { assetId, assetTag: "LAPTOP-1A" });
    await booted.t.run((ctx) => ctx.db.patch(assetId, { status: "in_stock", isArchived: true }));
    await expect(booted.admin.mutation(api.assets.updateTag, { assetId, assetTag: "LAPTOP-1B" })).rejects.toThrow(
      /Restore the asset/,
    );
    // Archived assets do not scan, by current or old tag.
    expect(await scanAssetIds(booted, "LAPTOP-1")).toEqual([]);
    const aliasesBefore = await booted.t.run((ctx) => ctx.db.query("assetTagAliases").collect());
    expect(aliasesBefore).toHaveLength(1);
    const { deleteAssetCascade } = await import("./lib/assetDelete");
    await booted.t.run(async (ctx) => {
      const asset = await ctx.db.get(assetId);
      await deleteAssetCascade(ctx, asset!, Date.now());
    });
    expect(await booted.t.run((ctx) => ctx.db.query("assetTagAliases").collect())).toEqual([]);
  });

  test("the full catalog edit also keeps the old tag as an alias", async () => {
    const booted = await boot();
    const assetId = await makeAsset(booted, "LAPTOP-1");
    await booted.admin.mutation(api.assets.update, {
      assetId,
      assetTag: "LAPTOP-7",
      categoryId: booted.categoryId,
      name: "Laptop LAPTOP-1",
      condition: "good",
      status: "in_stock",
      serials: [{ serialRaw: "SN-LAPTOP-1", isPrimary: true }],
      customFields: [],
    });
    expect(await scanAssetIds(booted, "LAPTOP-1")).toEqual([assetId]);
    const audits = await booted.t.run((ctx) => ctx.db.query("auditEvents").collect());
    expect(audits.some((row) => row.action === "asset.tag_changed")).toBe(true);
  });
});

describe("Intune assets default their tag to the device name", () => {
  test("tag = device name, uppercase; name stays the device name", async () => {
    const booted = await boot();
    await syncGraph(booted, [LAPTOP]);
    const assetId = await approveCreate(booted, "intune-1");
    const asset = await booted.admin.query(api.assets.get, { assetId });
    expect(asset.assetTag).toBe("LT-KROFNRKAN");
    expect(asset.name).toBe("lt-krofnrkan");
    expect(assetLabelPayload(asset.assetTag)).toBe("LT-KROFNRKAN");
    expect(await scanAssetIds(booted, "LT-KROFNRKAN")).toEqual([assetId]);
  });

  test("falls back to managedDeviceName, then model + serial, then a generated tag", async () => {
    const booted = await boot();
    await syncGraph(booted, [
      { ...LAPTOP, id: "m-1", deviceName: " ", managedDeviceName: "KROFF-MANAGED", serialNumber: "SN-M1" },
      { ...LAPTOP, id: "m-2", deviceName: "", managedDeviceName: "", serialNumber: "SN-M2" },
      { ...LAPTOP, id: "m-3", deviceName: "", managedDeviceName: "", model: "", serialNumber: "" },
    ]);
    expect(await tagOf(booted, await approveCreate(booted, "m-1"))).toBe("KROFF-MANAGED");
    expect(await tagOf(booted, await approveCreate(booted, "m-2"))).toBe("LATITUDE-7440-SN-M2");
    // No name at all: the generated INT- tag from before.
    expect(await tagOf(booted, await approveCreate(booted, "m-3"))).toMatch(/^INT-/);
  });

  test("collisions get -2, -3; old tags of other assets count as taken", async () => {
    const booted = await boot();
    await makeAsset(booted, "LT-KROFNRKAN", "Hand-made", "SN-HAND");
    const renamed = await makeAsset(booted, "TEMP-1", "Renamed", "SN-REN");
    await booted.admin.mutation(api.assets.updateTag, { assetId: renamed, assetTag: "LT-KROFNRKAN-2" });
    await booted.admin.mutation(api.assets.updateTag, { assetId: renamed, assetTag: "TEMP-9" });
    // LT-KROFNRKAN-2 is now an alias of "Renamed", so the next free is -3.
    await syncGraph(booted, [
      LAPTOP,
      { ...LAPTOP, id: "intune-2", serialNumber: "SN-KROF-2" },
    ]);
    expect(await tagOf(booted, await approveCreate(booted, "intune-1"))).toBe("LT-KROFNRKAN-3");
    expect(await tagOf(booted, await approveCreate(booted, "intune-2"))).toBe("LT-KROFNRKAN-4");
  });

  test("a typed tag on approve wins; a taken typed tag is a conflict", async () => {
    const booted = await boot();
    await makeAsset(booted, "DESK-1", "Desk", "SN-DESK");
    await syncGraph(booted, [LAPTOP]);
    await expect(approveCreate(booted, "intune-1", "desk-1")).rejects.toThrow(/already used/);
    expect(await tagOf(booted, await approveCreate(booted, "intune-1", "kim-laptop"))).toBe("KIM-LAPTOP");
  });

  test("auto-approve uses the device name tag too", async () => {
    const booted = await boot();
    await booted.t.run(async (ctx) => {
      await ctx.db.insert("platformTenetOverrides", {
        tenantId: booted.tenantId,
        settingsJson: JSON.stringify({ discovery: { requireHumanApproval: false } }),
        updatedAt: Date.now(),
      });
    });
    const stats = await syncGraph(booted, [LAPTOP]);
    expect(stats.assetsCreated).toBe(1);
    const { assets } = await booted.admin.query(api.assets.list, {});
    expect(assets.map((asset) => asset.assetTag)).toEqual(["LT-KROFNRKAN"]);
  });

  test("resync never changes the tag, edited or not", async () => {
    const booted = await boot();
    const seenAt = Date.now();
    await syncGraph(booted, [LAPTOP], seenAt);
    const untouched = await approveCreate(booted, "intune-1");
    await syncGraph(booted, [{ ...LAPTOP, deviceName: "LT-RENAMED" }], seenAt + 1000);
    // The name follows Intune (unchanged behavior); the tag on the label does not.
    expect((await booted.admin.query(api.assets.get, { assetId: untouched })).name).toBe("LT-RENAMED");
    expect(await tagOf(booted, untouched)).toBe("LT-KROFNRKAN");

    await booted.admin.mutation(api.assets.updateTag, { assetId: untouched, assetTag: "KIM-TRAVEL" });
    await syncGraph(booted, [{ ...LAPTOP, deviceName: "LT-AGAIN" }], seenAt + 2000);
    await syncGraph(booted, [LAPTOP], seenAt + 3000);
    expect(await tagOf(booted, untouched)).toBe("KIM-TRAVEL");
  });

  test("Datto and hand-made assets keep their tags as before", async () => {
    const booted = await boot();
    await booted.t.mutation(internal.discovery.applySyncBatch, {
      tenantId: booted.tenantId,
      provider: "datto",
      seenAt: Date.now(),
      devices: [{ externalId: "datto-a", name: "Ada desktop", serialRaw: "SN-A-1" }],
    });
    const dattoId = await approveCreate(booted, "datto-a");
    expect(await tagOf(booted, dattoId)).toBe("DAT-SNA1");
    const manual = await makeAsset(booted, "laptop-0001", "Manual");
    expect(await tagOf(booted, manual)).toBe("LAPTOP-0001");
  });
});

describe("intuneTagBase", () => {
  test("maps names into the tag alphabet within 40 characters", () => {
    expect(intuneTagBase("lt-krofnrkan")).toBe("LT-KROFNRKAN");
    expect(intuneTagBase("  Kim's  MacBook Pro ")).toBe("KIM-S-MACBOOK-PRO");
    expect(intuneTagBase("Café-Kiosk #3")).toBe("CAFE-KIOSK-3");
    expect(intuneTagBase("Latitude 7440 SN-KROF-1")).toBe("LATITUDE-7440-SN-KROF-1");
    expect(intuneTagBase("Unnamed device")).toBeNull();
    expect(intuneTagBase("###")).toBeNull();
    expect(intuneTagBase(undefined)).toBeNull();
    const long = intuneTagBase(`LT-${"X".repeat(150)}`)!;
    expect(long).toHaveLength(40);
    expect(suffixedTag(long, 12)).toHaveLength(40);
    expect(suffixedTag(long, 12).endsWith("-12")).toBe(true);
    expect(suffixedTag("A-B", 1)).toBe("A-B");
  });
});
