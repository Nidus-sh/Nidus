/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { describe, expect, test } from "vitest";
import { api, internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { intuneDeviceName, parseIntunePage } from "./lib/discoveryFetch";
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
const ADMIN_OID = "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee";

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

/** Feed raw Graph managedDevices rows through the real parser and ingest. */
async function syncGraph(booted: Booted, rows: Array<Record<string, unknown>>, seenAt = Date.now()) {
  const { devices } = parseIntunePage({ value: rows });
  return booted.t.mutation(internal.discovery.applySyncBatch, {
    tenantId: booted.tenantId,
    provider: "intune",
    seenAt,
    devices,
  });
}

async function approveCreate(booted: Booted, externalId: string) {
  const queue = await booted.admin.query(api.discovery.queue, { bucket: "new" });
  const candidate = queue.candidates.find((row) => row.externalId === externalId);
  if (!candidate) {
    throw new Error(`missing candidate ${externalId}`);
  }
  const created = await booted.admin.mutation(api.discovery.decide, {
    candidateId: candidate.id,
    decision: "approve_create",
    categoryId: booted.categoryId,
  });
  return created.assetId!;
}

async function assetName(booted: Booted, assetId: Id<"assets">) {
  return (await booted.admin.query(api.assets.get, { assetId })).name;
}

const LAPTOP = {
  id: "intune-1",
  deviceName: "LT-KROFNRKAN",
  managedDeviceName: "kroff_Windows_1/2/2026_9:00 AM",
  userDisplayName: "Kim Roff",
  userPrincipalName: "kim.roff@contoso.example",
  emailAddress: "kim.roff@contoso.example",
  serialNumber: "SN-KROF-1",
  manufacturer: "Dell Inc.",
  model: "Latitude 7440",
};

describe("Intune device name parsing", () => {
  test("uses deviceName, trimmed, and never the user's name", () => {
    expect(intuneDeviceName({ ...LAPTOP, deviceName: "  LT-KROFNRKAN \n" })).toEqual({
      name: "LT-KROFNRKAN",
      nameFromDevice: true,
    });
    const [device] = parseIntunePage({ value: [LAPTOP] }).devices;
    expect(device?.name).toBe("LT-KROFNRKAN");
    expect(device?.name).not.toContain("Kim");
  });

  test("falls back to managedDeviceName, then model and serial, when deviceName is blank", () => {
    expect(intuneDeviceName({ ...LAPTOP, deviceName: "   " })).toEqual({
      name: "kroff_Windows_1/2/2026_9:00 AM",
      nameFromDevice: true,
    });
    expect(intuneDeviceName({ ...LAPTOP, deviceName: undefined, managedDeviceName: "" })).toEqual({
      name: "Latitude 7440 SN-KROF-1",
      nameFromDevice: false,
    });
    expect(intuneDeviceName({ userDisplayName: "Kim Roff" })).toEqual({
      name: "Unnamed device",
      nameFromDevice: false,
    });
  });
});

describe("assets created from Intune use the device name", () => {
  test("approve_create names the asset after the trimmed deviceName", async () => {
    const booted = await boot();
    await syncGraph(booted, [{ ...LAPTOP, deviceName: "  LT-KROFNRKAN  " }]);
    const assetId = await approveCreate(booted, "intune-1");
    expect(await assetName(booted, assetId)).toBe("LT-KROFNRKAN");
    const asset = await booted.t.run((ctx) => ctx.db.get(assetId));
    expect(asset?.discoveryName).toBe("LT-KROFNRKAN");
    expect(asset?.searchText).toContain("LT-KROFNRKAN");
    // The discovered record keeps the device name too.
    const record = await booted.t.run((ctx) =>
      ctx.db
        .query("assetSourceRecords")
        .withIndex("by_company_source_external", (q) =>
          q.eq("tenantId", booted.tenantId).eq("source", "intune").eq("externalId", "intune-1"),
        )
        .unique(),
    );
    expect(JSON.parse(record?.payloadJson ?? "{}").name).toBe("LT-KROFNRKAN");
  });

  test("falls back to model and serial when the device has no name", async () => {
    const booted = await boot();
    await syncGraph(booted, [{ ...LAPTOP, deviceName: "", managedDeviceName: " " }]);
    const assetId = await approveCreate(booted, "intune-1");
    expect(await assetName(booted, assetId)).toBe("Latitude 7440 SN-KROF-1");
  });

  test("auto-approve (human approval off) also uses the device name", async () => {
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
    expect(assets.map((asset) => asset.name)).toEqual(["LT-KROFNRKAN"]);
  });

  test("a long device name is cut to the 120 character asset name limit", async () => {
    const booted = await boot();
    await syncGraph(booted, [{ ...LAPTOP, deviceName: `LT-${"X".repeat(150)}` }]);
    const assetId = await approveCreate(booted, "intune-1");
    expect(await assetName(booted, assetId)).toBe(`LT-${"X".repeat(117)}`);
  });
});

describe("resync keeps names people typed", () => {
  test("renames an untouched asset when Intune renames the device", async () => {
    const booted = await boot();
    const seenAt = Date.now();
    await syncGraph(booted, [LAPTOP], seenAt);
    const assetId = await approveCreate(booted, "intune-1");
    await syncGraph(booted, [{ ...LAPTOP, deviceName: " LT-KROFNRKAN2 " }], seenAt + 1000);
    expect(await assetName(booted, assetId)).toBe("LT-KROFNRKAN2");
    const audit = await booted.t.run((ctx) => ctx.db.query("auditEvents").collect());
    expect(audit.some((row) => row.action === "discovery.asset_renamed" && row.entityId === assetId)).toBe(true);
    // A fallback name never replaces the device name.
    await syncGraph(booted, [{ ...LAPTOP, deviceName: "", managedDeviceName: "" }], seenAt + 2000);
    expect(await assetName(booted, assetId)).toBe("LT-KROFNRKAN2");
  });

  test("a name a person edited is preserved on resync", async () => {
    const booted = await boot();
    const seenAt = Date.now();
    await syncGraph(booted, [LAPTOP], seenAt);
    const assetId = await approveCreate(booted, "intune-1");
    const asset = await booted.admin.query(api.assets.get, { assetId });
    await booted.admin.mutation(api.assets.update, {
      assetId,
      assetTag: asset.assetTag,
      categoryId: booted.categoryId,
      name: "Kim's travel laptop",
      condition: asset.condition,
      status: asset.status,
      serials: [{ serialRaw: "SN-KROF-1", isPrimary: true }],
      customFields: [],
    });
    await syncGraph(booted, [{ ...LAPTOP, deviceName: "LT-RENAMED" }], seenAt + 1000);
    expect(await assetName(booted, assetId)).toBe("Kim's travel laptop");
    await syncGraph(booted, [LAPTOP], seenAt + 2000);
    expect(await assetName(booted, assetId)).toBe("Kim's travel laptop");
  });

  test("a hand-made asset linked to an Intune device keeps its name", async () => {
    const booted = await boot();
    const { assetId } = await booted.admin.mutation(api.assets.create, {
      assetTag: "LAPTOP-9",
      categoryId: booted.categoryId,
      name: "Front desk laptop",
      condition: "good",
      status: "in_stock",
      serials: [{ serialRaw: "SN-KROF-1", isPrimary: true }],
      customFields: [],
    });
    const seenAt = Date.now();
    await syncGraph(booted, [LAPTOP], seenAt);
    const proposed = await booted.admin.query(api.discovery.queue, { bucket: "conflict" });
    const candidate = proposed.candidates.find((row) => row.externalId === "intune-1");
    if (!candidate) {
      throw new Error("missing candidate");
    }
    await booted.admin.mutation(api.discovery.decide, { candidateId: candidate.id, decision: "approve_link", assetId });
    await syncGraph(booted, [{ ...LAPTOP, deviceName: "LT-OTHER" }], seenAt + 1000);
    expect(await assetName(booted, assetId)).toBe("Front desk laptop");
  });
});
