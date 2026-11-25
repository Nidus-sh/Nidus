/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { describe, expect, test } from "vitest";
import { api, internal } from "./_generated/api";
import { fetchIntuneDevices, parseDattoPage, parseIntunePage } from "./lib/discoveryFetch";
import {
  dattoDeviceUrl,
  dattoWebRemoteUrl,
  intuneDeviceUrl,
  normalizeDevice,
  sourcePayload,
} from "./lib/discoveryModel";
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
const TENANT_B = "22222222-2222-4222-8222-222222222222";
const CLIENT_B = "33333333-3333-4333-8333-333333333333";
const INTUNE_APP = "44444444-4444-4444-8444-444444444444";
const ADMIN_GROUP = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const TECH_GROUP = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const VIEWER_GROUP = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
const ADMIN_OID = "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee";
const TECH_OID = "ffffffff-ffff-4fff-8fff-ffffffffffff";
const VIEWER_OID = "12121212-1212-4212-8212-121212121212";
const OTHER_OID = "56565656-5656-4565-8565-565656565656";
const INTUNE_SECRET = "intune-secret-value";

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
  await t.mutation(internal.tenants.provision, {
    name: "Northwind",
    slug: "northwind",
    entraDirectoryId: TENANT_B,
    clientId: CLIENT_B,
    clientSecret: "northwind-secret",
  });
  await t.mutation(internal.authz.applyDirectorySync, {
    betterAuthUserId: "ba-other",
    entraObjectId: OTHER_OID,
    entraTenantId: TENANT_B,
    displayName: "Bea North",
    groupIds: [],
    source: "graph",
  });
  return {
    t,
    admin: t.withIdentity({ subject: "ba-admin" }),
    other: t.withIdentity({ subject: "ba-other" }),
  };
}

async function syncRole(
  t: Awaited<ReturnType<typeof boot>>["t"],
  args: {
    betterAuthUserId: string;
    entraObjectId: string;
    groupIds: string[];
    displayName: string;
  },
) {
  await t.mutation(internal.authz.applyDirectorySync, {
    ...args,
    entraTenantId: TENANT_A,
    source: "graph",
  });
  return t.withIdentity({ subject: args.betterAuthUserId });
}

async function category(admin: Awaited<ReturnType<typeof boot>>["admin"]) {
  const created = await admin.mutation(api.categories.create, {
    name: "Laptops",
    kind: "asset",
  });
  return created.categoryId;
}

describe("discovery parsers", () => {
  test("reads Intune and Datto pages and ignores off-host next links", () => {
    const intune = parseIntunePage({
      value: [{ id: "device-1", deviceName: "Laptop", serialNumber: "sn-1", manufacturer: "Dell", model: "X" }],
      "@odata.nextLink": "https://evil.example/next",
    });
    expect(intune.devices).toEqual([
      {
        externalId: "device-1",
        name: "Laptop",
        nameFromDevice: true,
        serialRaw: "sn-1",
        manufacturer: "Dell",
        model: "X",
        operatingSystem: undefined,
        userPrincipalName: undefined,
      },
    ]);
    expect(intune.nextUrl).toBeNull();

    const datto = parseDattoPage(
      {
        devices: [{ uid: "d-1", hostname: "Desk", serialNumber: "abc" }],
        pageDetails: { nextPageUrl: "https://evil.example/devices" },
      },
      "https://pinotage-api.centrastage.net",
    );
    expect(datto.devices[0]?.externalId).toBe("d-1");
    expect(datto.nextUrl).toBeNull();
  });

  test("Datto parse keeps the numeric console id and portalUrl", () => {
    const datto = parseDattoPage(
      {
        devices: [
          {
            id: 1234567,
            uid: "d-1",
            hostname: "Desk",
            portalUrl: "https://merlot.centrastage.net/csm/search?qs=uid%3Ad-1",
            webRemoteUrl: "https://merlot.rmm.datto.com/web-remote/1234567",
          },
          { id: "not-a-number", uid: "d-2", hostname: "Desk 2", webRemoteURL: "https://evil.example/web-remote/2" },
        ],
      },
      "https://merlot-api.centrastage.net",
    );
    expect(datto.devices[0]?.consoleDeviceId).toBe("1234567");
    expect(datto.devices[0]?.portalUrl).toBe("https://merlot.centrastage.net/csm/search?qs=uid%3Ad-1");
    expect(datto.devices[0]?.webRemoteUrl).toBe("https://merlot.rmm.datto.com/web-remote/1234567");
    expect(datto.devices[1]?.consoleDeviceId).toBeUndefined();
    expect(normalizeDevice(datto.devices[1]!)?.webRemoteUrl).toBeNull();

    const normalized = normalizeDevice({ ...datto.devices[0]!, portalUrl: "https://evil.example/device/1" });
    expect(normalized?.consoleDeviceId).toBe("1234567");
    expect(normalized?.portalUrl).toBeNull();
    const payload = JSON.parse(sourcePayload("datto", normalized!)) as Record<string, unknown>;
    expect(payload.consoleDeviceId).toBe("1234567");
    expect(payload).not.toHaveProperty("portalUrl");
    expect(payload.webRemoteUrl).toBe("https://merlot.rmm.datto.com/web-remote/1234567");
  });

  test("Intune token failures do not include the client secret", async () => {
    const secret = "super-secret-intune-value";
    const fetchImpl: typeof fetch = async () =>
      new Response(JSON.stringify({ error: secret }), { status: 401 });
    await expect(
      fetchIntuneDevices(
        {
          directoryId: TENANT_A,
          clientId: INTUNE_APP,
          clientSecret: secret,
        },
        fetchImpl,
      ),
    ).rejects.toThrow(/Intune token request failed \(401\)/);
  });
});

describe("discovery sync and approval", () => {
  test("sync stores source devices and does not create assets", async () => {
    const { t, admin } = await boot();
    const access = await admin.query(api.authz.getMyAccess, {});
    const tenantId = access.company?.id;
    if (!tenantId) {
      throw new Error("missing company");
    }
    const stats = await t.mutation(internal.discovery.applySyncBatch, {
      tenantId,
      provider: "intune",
      seenAt: Date.now(),
      devices: [
        {
          externalId: "intune-new",
          name: "New laptop",
          serialRaw: "SN-NEW-1",
          manufacturer: "Dell",
          model: "Latitude",
          userPrincipalName: "ada@contoso.example",
        },
      ],
    });
    expect(stats.assetsCreated).toBe(0);
    expect((await admin.query(api.assets.list, {})).assets).toEqual([]);
    const queue = await admin.query(api.discovery.queue, { bucket: "new" });
    expect(queue.candidates.map((row) => row.displayName)).toEqual(["New laptop"]);
    expect(queue.candidates[0]?.recordKind).toBe("external_source");
    expect(queue.candidates[0]?.conflictFlags).not.toContain("serial_ambiguous");
  });

  test("queue search and filters cover the whole bucket", async () => {
    const { t, admin } = await boot();
    const tenantId = (await admin.query(api.authz.getMyAccess, {})).company?.id;
    if (!tenantId) {
      throw new Error("missing company");
    }
    const seenAt = Date.now();
    await t.mutation(internal.discovery.applySyncBatch, {
      tenantId,
      provider: "intune",
      seenAt,
      devices: [
        { externalId: "i-1", name: "Finance laptop", serialRaw: "SN-FIN-1", manufacturer: "Dell", model: "Latitude" },
        { externalId: "i-2", name: "Design laptop", serialRaw: "SN-DES-1", manufacturer: "Apple", model: "MacBook Pro" },
      ],
    });
    await t.mutation(internal.discovery.applySyncBatch, {
      tenantId,
      provider: "datto",
      seenAt,
      devices: [{ externalId: "d-1", name: "Front desk PC", serialRaw: "SN-FD-1", manufacturer: "Dell" }],
    });
    const names = async (args: { search?: string; source?: "intune" | "datto"; manufacturer?: string }) =>
      (await admin.query(api.discovery.queue, { bucket: "new", ...args })).candidates.map((row) => row.displayName).sort();

    expect((await admin.query(api.discovery.queue, { bucket: "new" })).manufacturers).toEqual(["Apple", "Dell"]);
    expect(await names({ search: "macbook" })).toEqual(["Design laptop"]);
    expect(await names({ search: "sn-fin" })).toEqual(["Finance laptop"]);
    expect(await names({ source: "datto" })).toEqual(["Front desk PC"]);
    expect(await names({ manufacturer: "Dell", source: "intune" })).toEqual(["Finance laptop"]);
    const none = await admin.query(api.discovery.queue, { bucket: "new", search: "nothing like this" });
    expect(none).toMatchObject({ candidates: [], matching: 0 });
  });

  test("hides another company's candidates and treats their ids as missing", async () => {
    const { t, admin, other } = await boot();
    const access = await admin.query(api.authz.getMyAccess, {});
    const tenantId = access.company?.id;
    if (!tenantId) {
      throw new Error("missing company");
    }
    await t.mutation(internal.discovery.applySyncBatch, {
      tenantId,
      provider: "datto",
      seenAt: Date.now(),
      devices: [{ externalId: "datto-a", name: "Ada desktop", serialRaw: "SN-A-1" }],
    });
    const mine = await admin.query(api.discovery.queue, { bucket: "new" });
    const candidateId = mine.candidates[0]?.id;
    if (!candidateId) {
      throw new Error("missing candidate");
    }
    expect((await other.query(api.discovery.queue, { bucket: "new" })).candidates).toEqual([]);
    await expect(
      other.mutation(api.discovery.decide, { candidateId, decision: "ignore" }),
    ).rejects.toThrow(/not found/i);
    const otherSettings = await other.query(api.discovery.getSettings, {});
    expect(JSON.stringify(otherSettings)).not.toContain("Ada desktop");
  });

  test("links a single serial match on sync, needs a person for the rest, and never makes a second asset for a serial", async () => {
    const { t, admin } = await boot();
    const categoryId = await category(admin);
    const access = await admin.query(api.authz.getMyAccess, {});
    const tenantId = access.company?.id;
    if (!tenantId) {
      throw new Error("missing company");
    }
    await admin.mutation(api.assets.create, {
      assetTag: "LAPTOP-1",
      categoryId,
      name: "Existing laptop",
      condition: "good",
      status: "in_stock",
      serials: [{ serialRaw: "SN-KEEP-1", isPrimary: true }],
      customFields: [],
    });
    await t.mutation(internal.discovery.applySyncBatch, {
      tenantId,
      provider: "intune",
      seenAt: Date.now(),
      devices: [
        { externalId: "match-1", name: "Existing laptop", serialRaw: "sn keep 1", manufacturer: "Dell", model: "Latitude" },
        { externalId: "fresh-1", name: "Brand new", serialRaw: "SN-FRESH-1", manufacturer: "HP", model: "Elite" },
      ],
    });
    // A serial on exactly one asset is linked on sync, with no person in the loop.
    expect((await admin.query(api.assets.list, {})).assets).toHaveLength(1);
    expect((await admin.query(api.discovery.queue, { bucket: "proposed" })).candidates).toEqual([]);
    const match = (await admin.query(api.discovery.queue, { bucket: "approved" })).candidates.find(
      (row) => row.externalId === "match-1",
    );
    expect(match?.proposedAssetTag).toBe("LAPTOP-1");
    if (!match) {
      throw new Error("missing match");
    }
    await expect(
      admin.mutation(api.discovery.decide, {
        candidateId: match.id,
        decision: "approve_create",
        categoryId,
      }),
    ).rejects.toThrow(/already linked/i);

    const fresh = (await admin.query(api.discovery.queue, { bucket: "new" })).candidates.find(
      (row) => row.externalId === "fresh-1",
    );
    if (!fresh) {
      throw new Error("missing fresh candidate");
    }
    const created = await admin.mutation(api.discovery.decide, {
      candidateId: fresh.id,
      decision: "approve_create",
      categoryId,
    });
    expect((await admin.query(api.assets.list, {})).assets).toHaveLength(2);
    await expect(
      admin.mutation(api.discovery.decide, {
        candidateId: fresh.id,
        decision: "approve_create",
        categoryId,
      }),
    ).rejects.toThrow(/already linked/i);

    await t.mutation(internal.discovery.applySyncBatch, {
      tenantId,
      provider: "datto",
      seenAt: Date.now(),
      devices: [{ externalId: "datto-fresh", name: "Brand new", serialRaw: "SN-FRESH-1", model: "Other" }],
    });
    // Another source with the same serial links to the same asset, never a second one.
    const datto = (await admin.query(api.discovery.queue, { bucket: "approved" })).candidates.find(
      (row) => row.externalId === "datto-fresh",
    );
    expect(datto?.proposedAssetTag).toBe(created.assetTag);
    expect((await admin.query(api.assets.list, {})).assets).toHaveLength(2);

    // A serial on two assets still needs a person, and cannot become a third.
    for (const tag of ["TWIN-1", "TWIN-2"]) {
      await admin.mutation(api.assets.create, {
        assetTag: tag,
        categoryId,
        name: tag,
        condition: "good",
        status: "in_stock",
        serials: [{ serialRaw: "SN-TWIN", isPrimary: true }],
        customFields: [],
      });
    }
    await t.mutation(internal.discovery.applySyncBatch, {
      tenantId,
      provider: "intune",
      seenAt: Date.now(),
      devices: [{ externalId: "twin-device", name: "Twin", serialRaw: "SN-TWIN" }],
    });
    const twin = (await admin.query(api.discovery.queue, { bucket: "conflict" })).candidates.find(
      (row) => row.externalId === "twin-device",
    );
    expect(twin?.conflictFlags).toContain("serial_ambiguous");
    if (!twin) {
      throw new Error("missing twin");
    }
    await expect(
      admin.mutation(api.discovery.decide, {
        candidateId: twin.id,
        decision: "approve_create",
        categoryId,
      }),
    ).rejects.toThrow(/already has this serial/i);
    expect((await admin.query(api.assets.get, { assetId: created.assetId! })).assigneeId).toBeNull();
  });

  test("flags a missing source device and does not retire or archive the asset", async () => {
    const { t, admin } = await boot();
    const categoryId = await category(admin);
    const access = await admin.query(api.authz.getMyAccess, {});
    const tenantId = access.company?.id;
    if (!tenantId) {
      throw new Error("missing company");
    }
    const seenAt = Date.now();
    await t.mutation(internal.discovery.applySyncBatch, {
      tenantId,
      provider: "intune",
      seenAt,
      devices: [{ externalId: "gone-soon", name: "Loaner", serialRaw: "SN-GONE-1" }],
    });
    const candidate = (await admin.query(api.discovery.queue, { bucket: "new" })).candidates[0];
    if (!candidate) {
      throw new Error("missing candidate");
    }
    const created = await admin.mutation(api.discovery.decide, {
      candidateId: candidate.id,
      decision: "approve_create",
      categoryId,
    });
    await t.mutation(internal.discovery.applySyncBatch, {
      tenantId,
      provider: "intune",
      seenAt: seenAt + 1000,
      devices: [],
    });
    const asset = await admin.query(api.assets.get, { assetId: created.assetId! });
    expect(asset.status).toBe("in_stock");
    expect(asset.isArchived).toBe(false);
    expect(asset.sourceAbsentSince).toBe(seenAt + 1000);
    const absent = await admin.query(api.discovery.queue, { bucket: "absent" });
    expect(absent.candidates.map((row) => row.externalId)).toContain("gone-soon");
    expect((await admin.query(api.assets.list, {})).assets).toHaveLength(1);
  });

  test("keeps secrets off the admin query and shows a failed sync", async () => {
    const { t, admin } = await boot();
    await admin.mutation(api.discovery.updateIntune, {
      enabled: true,
      credentialSource: "custom",
      directoryId: TENANT_A,
      clientId: INTUNE_APP,
      clientSecret: INTUNE_SECRET,
    });
    const settings = await admin.query(api.discovery.getSettings, {});
    expect(settings.intune.clientSecretConfigured).toBe(true);
    expect(settings.intune.clientSecretLast4).toBe("alue");
    expect(JSON.stringify(settings)).not.toContain(INTUNE_SECRET);

    const access = await admin.query(api.authz.getMyAccess, {});
    const tenantId = access.company?.id;
    if (!tenantId) {
      throw new Error("missing company");
    }
    process.env.ITAM_DISCOVERY_DRY_RUN = "fail";
    try {
      const result = await t.action(internal.discovery.syncProvider, { tenantId, provider: "intune" });
      expect(result.ok).toBe(false);
    } finally {
      delete process.env.ITAM_DISCOVERY_DRY_RUN;
    }
    const health = await admin.query(api.discovery.queue, { bucket: "new" });
    expect(health.health.intune.lastStatus).toBe("failed");
    expect(health.health.intune.lastError).toMatch(/401/);
    expect((await admin.query(api.assets.list, {})).assets).toEqual([]);
  });

  test("fixture sync and localhost sample load never create assets", async () => {
    const { t, admin } = await boot();
    await admin.mutation(api.discovery.updateIntune, {
      enabled: true,
      credentialSource: "entra",
    });
    const access = await admin.query(api.authz.getMyAccess, {});
    const tenantId = access.company?.id;
    if (!tenantId) {
      throw new Error("missing company");
    }
    process.env.ITAM_DISCOVERY_DRY_RUN = "fixtures";
    try {
      const result = await t.action(internal.discovery.syncProvider, { tenantId, provider: "intune" });
      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.stats.assetsCreated).toBe(0);
      }
    } finally {
      delete process.env.ITAM_DISCOVERY_DRY_RUN;
    }
    expect((await admin.query(api.assets.list, {})).assets).toEqual([]);
    expect((await admin.query(api.discovery.queue, { bucket: "new" })).candidates.length).toBeGreaterThan(0);

    await expect(admin.mutation(api.discovery.loadSample, {})).rejects.toThrow(/localhost preview/i);
    process.env.ITAM_LOCAL_DEV_BYPASS = "true";
    process.env.SITE_URL = "http://127.0.0.1:43123";
    try {
      const sample = await admin.mutation(api.discovery.loadSample, {});
      expect(sample.assetsCreated).toBe(0);
    } finally {
      delete process.env.ITAM_LOCAL_DEV_BYPASS;
      delete process.env.SITE_URL;
    }
    expect((await admin.query(api.assets.list, {})).assets).toEqual([]);
  });

  test("discovery.approve is required to decide, and admin.access is required to save connectors", async () => {
    const { t, admin } = await boot();
    await admin.mutation(api.authz.upsertGroupMapping, {
      entraGroupObjectId: TECH_GROUP,
      roleKey: "tech",
    });
    await admin.mutation(api.authz.upsertGroupMapping, {
      entraGroupObjectId: VIEWER_GROUP,
      roleKey: "viewer",
    });
    const tech = await syncRole(t, {
      betterAuthUserId: "ba-tech",
      entraObjectId: TECH_OID,
      groupIds: [TECH_GROUP],
      displayName: "Tech",
    });
    const viewer = await syncRole(t, {
      betterAuthUserId: "ba-viewer",
      entraObjectId: VIEWER_OID,
      groupIds: [VIEWER_GROUP],
      displayName: "Viewer",
    });
    const access = await admin.query(api.authz.getMyAccess, {});
    const tenantId = access.company?.id;
    if (!tenantId) {
      throw new Error("missing company");
    }
    await t.mutation(internal.discovery.applySyncBatch, {
      tenantId,
      provider: "intune",
      seenAt: Date.now(),
      devices: [{ externalId: "perm-1", name: "Perm laptop", serialRaw: "SN-PERM-1" }],
    });
    const candidateId = (await tech.query(api.discovery.queue, { bucket: "new" })).candidates[0]?.id;
    if (!candidateId) {
      throw new Error("missing candidate");
    }
    await expect(viewer.query(api.discovery.queue, { bucket: "new" })).rejects.toThrow(/Missing permission/);
    await expect(tech.mutation(api.discovery.decide, { candidateId, decision: "ignore" })).rejects.toThrow(
      /Missing permission/,
    );
    await expect(
      tech.mutation(api.discovery.updateIntune, { enabled: true, credentialSource: "entra" }),
    ).rejects.toThrow(/Missing permission/);
    await admin.mutation(api.discovery.decide, { candidateId, decision: "ignore" });
    const ignored = await admin.query(api.discovery.queue, { bucket: "ignored" });
    expect(ignored.candidates.map((row) => row.externalId)).toContain("perm-1");
  });
});

describe("open device in Intune", () => {
  const DEVICE_ID = "9a8b7c6d-1234-4abc-8def-0123456789ab";

  test("builds the managed device overview URL only from a GUID", () => {
    expect(intuneDeviceUrl(` ${DEVICE_ID.toUpperCase()} `)).toBe(
      `https://intune.microsoft.com/#view/Microsoft_Intune_Devices/DeviceSettingsMenuBlade/~/overview/mdmDeviceId/${DEVICE_ID}`,
    );
    expect(intuneDeviceUrl("sample-intune-new")).toBeNull();
    expect(intuneDeviceUrl(`${DEVICE_ID}/../x`)).toBeNull();
    expect(intuneDeviceUrl("")).toBeNull();
  });

  test("shows the link only when Intune is on and the asset has a usable Intune record", async () => {
    const { t, admin, other } = await boot();
    const categoryId = await category(admin);
    const created = await admin.mutation(api.assets.create, {
      assetTag: "LAPTOP-1",
      categoryId,
      name: "Laptop",
      condition: "good",
      status: "in_stock",
      serials: [],
      customFields: [],
    });
    const assetId = created.assetId;

    // Not connected: hidden even with no record.
    expect(await admin.query(api.discovery.intuneDeviceLink, { assetId })).toEqual({ state: "hidden" });

    await admin.mutation(api.discovery.updateIntune, { enabled: true, credentialSource: "entra" });
    // Connected but not linked to Intune: hidden.
    expect(await admin.query(api.discovery.intuneDeviceLink, { assetId })).toEqual({ state: "hidden" });

    const recordId = await t.run(async (ctx) => {
      const asset = await ctx.db.get(assetId);
      if (!asset) {
        throw new Error("missing asset");
      }
      return await ctx.db.insert("assetSourceRecords", {
        tenantId: asset.tenantId,
        assetId,
        source: "intune",
        externalId: "sample-intune-new",
        payloadJson: "{}",
        lastSeenAt: Date.now(),
      });
    });
    const bad = await admin.query(api.discovery.intuneDeviceLink, { assetId });
    expect(bad.state).toBe("unavailable");

    await t.run(async (ctx) => ctx.db.patch(recordId, { externalId: DEVICE_ID }));
    expect(await admin.query(api.discovery.intuneDeviceLink, { assetId })).toEqual({
      state: "ready",
      url: intuneDeviceUrl(DEVICE_ID),
    });

    await t.run(async (ctx) => ctx.db.patch(recordId, { absentSince: Date.now() }));
    expect(await admin.query(api.discovery.intuneDeviceLink, { assetId })).toEqual({
      state: "unavailable",
      reason: "Intune no longer reports this device.",
    });

    // Another company cannot read this asset's Intune link.
    await expect(other.query(api.discovery.intuneDeviceLink, { assetId })).rejects.toThrow();

    await admin.mutation(api.discovery.updateIntune, { enabled: false, credentialSource: "entra" });
    expect(await admin.query(api.discovery.intuneDeviceLink, { assetId })).toEqual({ state: "hidden" });
  });

  test("ignores another company's Intune record on the asset", async () => {
    const { t, admin } = await boot();
    const categoryId = await category(admin);
    const { assetId } = await admin.mutation(api.assets.create, {
      assetTag: "LAPTOP-2",
      categoryId,
      name: "Laptop",
      condition: "good",
      status: "in_stock",
      serials: [],
      customFields: [],
    });
    await admin.mutation(api.discovery.updateIntune, { enabled: true, credentialSource: "entra" });
    await t.run(async (ctx) => {
      const northwind = await ctx.db
        .query("tenants")
        .filter((q) => q.eq(q.field("slug"), "northwind"))
        .unique();
      if (!northwind) {
        throw new Error("missing northwind");
      }
      await ctx.db.insert("assetSourceRecords", {
        tenantId: northwind._id,
        assetId,
        source: "intune",
        externalId: DEVICE_ID,
        payloadJson: "{}",
        lastSeenAt: Date.now(),
      });
    });
    expect(await admin.query(api.discovery.intuneDeviceLink, { assetId })).toEqual({ state: "hidden" });
  });
});

describe("open device in Datto RMM", () => {
  const API_URL = "https://merlot-api.centrastage.net";

  test("builds the console URL from portalUrl or platform + numeric id", () => {
    expect(dattoDeviceUrl({ apiUrl: API_URL, consoleDeviceId: "1234567", portalUrl: null })).toBe(
      "https://merlot.rmm.datto.com/device/1234567",
    );
    expect(
      dattoDeviceUrl({
        apiUrl: API_URL,
        consoleDeviceId: "1234567",
        portalUrl: "https://merlot.rmm.datto.com/device/1234567/summary",
      }),
    ).toBe("https://merlot.rmm.datto.com/device/1234567/summary");
    // A non-Datto or API-host portalUrl falls back to the composed link.
    for (const portalUrl of [
      "https://evil.example/device/1",
      "http://merlot.rmm.datto.com/device/1",
      "https://merlot-api.centrastage.net/device/1",
      "https://user:pw@merlot.rmm.datto.com/device/1",
    ]) {
      expect(dattoDeviceUrl({ apiUrl: API_URL, consoleDeviceId: "42", portalUrl })).toBe(
        "https://merlot.rmm.datto.com/device/42",
      );
    }
    expect(dattoDeviceUrl({ apiUrl: API_URL, consoleDeviceId: "d-uid", portalUrl: null })).toBeNull();
    expect(dattoDeviceUrl({ apiUrl: API_URL, consoleDeviceId: "1/../2", portalUrl: null })).toBeNull();
    expect(dattoDeviceUrl({ apiUrl: "https://example.datto.com", consoleDeviceId: "42", portalUrl: null })).toBeNull();
    expect(dattoDeviceUrl({ apiUrl: null, consoleDeviceId: "42", portalUrl: null })).toBeNull();
  });

  test("shows the link only when Datto is on and the asset has a usable Datto record", async () => {
    const { t, admin, other } = await boot();
    const categoryId = await category(admin);
    const { assetId } = await admin.mutation(api.assets.create, {
      assetTag: "DESK-1",
      categoryId,
      name: "Desktop",
      condition: "good",
      status: "in_stock",
      serials: [],
      customFields: [],
    });

    expect(await admin.query(api.discovery.dattoDeviceLink, { assetId })).toEqual({ state: "hidden" });

    await admin.mutation(api.discovery.updateDatto, {
      enabled: true,
      apiUrl: API_URL,
      username: "datto-user",
      apiKey: "datto-api-key-1",
      apiSecret: "datto-api-secret-1",
      password: "datto-password-1",
    });
    expect(await admin.query(api.discovery.dattoDeviceLink, { assetId })).toEqual({ state: "hidden" });

    const recordId = await t.run(async (ctx) => {
      const asset = await ctx.db.get(assetId);
      if (!asset) {
        throw new Error("missing asset");
      }
      // Synced before the console id was stored: only the uid.
      return await ctx.db.insert("assetSourceRecords", {
        tenantId: asset.tenantId,
        assetId,
        source: "datto",
        externalId: "d-uid-1",
        payloadJson: JSON.stringify({ externalId: "d-uid-1" }),
        lastSeenAt: Date.now(),
      });
    });
    const missing = await admin.query(api.discovery.dattoDeviceLink, { assetId });
    expect(missing.state).toBe("unavailable");

    await t.run(async (ctx) =>
      ctx.db.patch(recordId, { payloadJson: JSON.stringify({ externalId: "d-uid-1", consoleDeviceId: "987" }) }),
    );
    expect(await admin.query(api.discovery.dattoDeviceLink, { assetId })).toEqual({
      state: "ready",
      url: "https://merlot.rmm.datto.com/device/987",
    });

    await t.run(async (ctx) => ctx.db.patch(recordId, { absentSince: Date.now() }));
    expect(await admin.query(api.discovery.dattoDeviceLink, { assetId })).toEqual({
      state: "unavailable",
      reason: "Datto RMM no longer reports this device.",
    });

    await expect(other.query(api.discovery.dattoDeviceLink, { assetId })).rejects.toThrow();

    await admin.mutation(api.discovery.updateDatto, { enabled: false, apiUrl: API_URL, username: "datto-user" });
    expect(await admin.query(api.discovery.dattoDeviceLink, { assetId })).toEqual({ state: "hidden" });
  });

  test("ignores another company's Datto record on the asset", async () => {
    const { t, admin } = await boot();
    const categoryId = await category(admin);
    const { assetId } = await admin.mutation(api.assets.create, {
      assetTag: "DESK-2",
      categoryId,
      name: "Desktop",
      condition: "good",
      status: "in_stock",
      serials: [],
      customFields: [],
    });
    await admin.mutation(api.discovery.updateDatto, {
      enabled: true,
      apiUrl: API_URL,
      username: "datto-user",
      apiKey: "datto-api-key-1",
      apiSecret: "datto-api-secret-1",
      password: "datto-password-1",
    });
    await t.run(async (ctx) => {
      const northwind = await ctx.db
        .query("tenants")
        .filter((q) => q.eq(q.field("slug"), "northwind"))
        .unique();
      if (!northwind) {
        throw new Error("missing northwind");
      }
      await ctx.db.insert("assetSourceRecords", {
        tenantId: northwind._id,
        assetId,
        source: "datto",
        externalId: "d-uid-9",
        payloadJson: JSON.stringify({ consoleDeviceId: "999" }),
        lastSeenAt: Date.now(),
      });
    });
    expect(await admin.query(api.discovery.dattoDeviceLink, { assetId })).toEqual({ state: "hidden" });
  });
});

describe("Datto Web Remote", () => {
  const API_URL = "https://merlot-api.centrastage.net";

  test("builds the Web Remote URL from webRemoteUrl or platform + numeric id", () => {
    expect(dattoWebRemoteUrl({ apiUrl: API_URL, consoleDeviceId: "1234567", webRemoteUrl: null })).toBe(
      "https://merlot.rmm.datto.com/web-remote/1234567",
    );
    expect(
      dattoWebRemoteUrl({
        apiUrl: API_URL,
        consoleDeviceId: "1",
        webRemoteUrl: "https://merlot.rmm.datto.com/web-remote/1234567",
      }),
    ).toBe("https://merlot.rmm.datto.com/web-remote/1234567");
    for (const webRemoteUrl of [
      "https://evil.example/web-remote/1",
      "http://merlot.rmm.datto.com/web-remote/1",
      "https://merlot-api.centrastage.net/web-remote/1",
    ]) {
      expect(dattoWebRemoteUrl({ apiUrl: API_URL, consoleDeviceId: "42", webRemoteUrl })).toBe(
        "https://merlot.rmm.datto.com/web-remote/42",
      );
    }
    expect(dattoWebRemoteUrl({ apiUrl: API_URL, consoleDeviceId: "d-uid", webRemoteUrl: null })).toBeNull();
    expect(dattoWebRemoteUrl({ apiUrl: null, consoleDeviceId: "42", webRemoteUrl: null })).toBeNull();
  });

  test("shown only to support.write users with a usable Datto record", async () => {
    const { t, admin, other } = await boot();
    const categoryId = await category(admin);
    const { assetId } = await admin.mutation(api.assets.create, {
      assetTag: "DESK-3",
      categoryId,
      name: "Desktop",
      condition: "good",
      status: "in_stock",
      serials: [],
      customFields: [],
    });
    await admin.mutation(api.authz.upsertGroupMapping, { entraGroupObjectId: TECH_GROUP, roleKey: "tech" });
    await admin.mutation(api.authz.upsertGroupMapping, { entraGroupObjectId: VIEWER_GROUP, roleKey: "viewer" });
    const tech = await syncRole(t, {
      betterAuthUserId: "ba-tech",
      entraObjectId: TECH_OID,
      groupIds: [TECH_GROUP],
      displayName: "Tech",
    });
    const viewer = await syncRole(t, {
      betterAuthUserId: "ba-viewer",
      entraObjectId: VIEWER_OID,
      groupIds: [VIEWER_GROUP],
      displayName: "Viewer",
    });

    expect(await tech.query(api.discovery.dattoWebRemoteLink, { assetId })).toEqual({ state: "hidden" });
    await admin.mutation(api.discovery.updateDatto, {
      enabled: true,
      apiUrl: API_URL,
      username: "datto-user",
      apiKey: "datto-api-key-1",
      apiSecret: "datto-api-secret-1",
      password: "datto-password-1",
    });
    const recordId = await t.run(async (ctx) => {
      const asset = await ctx.db.get(assetId);
      if (!asset) {
        throw new Error("missing asset");
      }
      return await ctx.db.insert("assetSourceRecords", {
        tenantId: asset.tenantId,
        assetId,
        source: "datto",
        externalId: "d-uid-3",
        payloadJson: JSON.stringify({ externalId: "d-uid-3" }),
        lastSeenAt: Date.now(),
      });
    });
    expect((await tech.query(api.discovery.dattoWebRemoteLink, { assetId })).state).toBe("unavailable");

    await t.run(async (ctx) =>
      ctx.db.patch(recordId, { payloadJson: JSON.stringify({ externalId: "d-uid-3", consoleDeviceId: "555" }) }),
    );
    const ready = { state: "ready", url: "https://merlot.rmm.datto.com/web-remote/555" };
    expect(await tech.query(api.discovery.dattoWebRemoteLink, { assetId })).toEqual(ready);
    expect(await admin.query(api.discovery.dattoWebRemoteLink, { assetId })).toEqual(ready);
    // Viewers can open the device page but not start a remote session.
    expect(await viewer.query(api.discovery.dattoDeviceLink, { assetId })).toEqual({
      state: "ready",
      url: "https://merlot.rmm.datto.com/device/555",
    });
    expect(await viewer.query(api.discovery.dattoWebRemoteLink, { assetId })).toEqual({ state: "hidden" });

    await t.run(async (ctx) => ctx.db.patch(recordId, { absentSince: Date.now() }));
    expect(await tech.query(api.discovery.dattoWebRemoteLink, { assetId })).toEqual({
      state: "unavailable",
      reason: "Datto RMM no longer reports this device.",
    });

    await expect(other.query(api.discovery.dattoWebRemoteLink, { assetId })).rejects.toThrow();
  });
});
