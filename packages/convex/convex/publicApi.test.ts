import { bytesToBase64Url, sha256Hex } from "@itam/shared";
import { openSecret } from "./lib/secretBox";
import { afterEach, describe, expect, test, vi } from "vitest";
import { bootTwoCompanies, makeAsset } from "../test/kit";
import { api, internal } from "./_generated/api";
import { signWebhook } from "./publicApi";

const hash = (key: string) => sha256Hex(new TextEncoder().encode(key));

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("API keys", () => {
  test("only a hash is stored; scopes, revocation and the module gate apply", async () => {
    const { t, admin, viewer } = await bootTwoCompanies(["api"]);
    await expect(viewer.mutation(api.publicApi.createKey, { name: "x", scopes: ["assets.read"] })).rejects.toThrow();
    const { key, keyId } = await admin.mutation(api.publicApi.createKey, { name: "Power BI", scopes: ["assets.read"] });
    expect(key.startsWith("nds_")).toBe(true);
    const stored = await t.run(async (ctx) => ctx.db.get(keyId));
    expect(JSON.stringify(stored)).not.toContain(key);
    expect(JSON.stringify(await admin.query(api.publicApi.listKeys, {}))).not.toContain(key);

    await makeAsset(admin, "API-1");
    const auth = await t.mutation(internal.publicApi.authorize, { keyHash: await hash(key) });
    expect(auth.ok).toBe(true);
    if (!auth.ok) return;
    const list = await t.query(internal.publicApi.read, { tenantId: auth.tenantId, scopes: auth.scopes, resource: "assets" });
    expect(list.status).toBe(200);
    expect((list.body as { data: Array<{ assetTag: string }> }).data.map((row) => row.assetTag)).toEqual(["API-1"]);
    const one = await t.query(internal.publicApi.read, { tenantId: auth.tenantId, scopes: auth.scopes, resource: "assets", id: "api-1" });
    expect(one.body).toMatchObject({ assetTag: "API-1", status: "in_stock" });
    expect((await t.query(internal.publicApi.read, { tenantId: auth.tenantId, scopes: auth.scopes, resource: "people" })).status).toBe(403);

    await admin.mutation(api.publicApi.revokeKey, { keyId });
    expect(await t.mutation(internal.publicApi.authorize, { keyHash: await hash(key) })).toMatchObject({ ok: false, status: 401 });
    expect(await t.mutation(internal.publicApi.authorize, { keyHash: await hash("nds_wrong") })).toMatchObject({ ok: false, status: 401 });
  });

  test("rate limit per key per minute", async () => {
    const { t, admin } = await bootTwoCompanies(["api"]);
    const { key } = await admin.mutation(api.publicApi.createKey, { name: "Script", scopes: ["assets.read"] });
    const keyHash = await hash(key);
    for (let index = 0; index < 120; index += 1) {
      expect(await t.mutation(internal.publicApi.authorize, { keyHash })).toMatchObject({ ok: true });
    }
    expect(await t.mutation(internal.publicApi.authorize, { keyHash })).toMatchObject({ ok: false, status: 429 });
    // The count lives in a few shard rows, and the key row is not rewritten per request (#172).
    const shards = await t.run(async (ctx) => await ctx.db.query("apiRateShards").collect());
    expect(shards.length).toBeLessThanOrEqual(4);
    expect(shards.reduce((sum, row) => sum + row.count, 0)).toBe(120);
  });
});

describe("webhooks", () => {
  test("an asset change is delivered once, signed, and failures retry", async () => {
    vi.useFakeTimers();
    const { t, admin } = await bootTwoCompanies(["api"]);
    await expect(admin.mutation(api.publicApi.createWebhook, { url: "http://hooks.example.com/x", events: ["asset.created"] })).rejects.toThrow(/https/);
    await expect(admin.mutation(api.publicApi.createWebhook, { url: "https://10.0.0.1/x", events: ["asset.created"] })).rejects.toThrow(/public/);
    const { secret } = await admin.mutation(api.publicApi.createWebhook, { url: "https://hooks.example.com/nidus", events: ["asset.created"] });

    const received: Array<{ body: string; signature: string; event: string }> = [];
    let status = 500;
    vi.stubGlobal("fetch", async (_url: string, init: RequestInit) => {
      const headers = init.headers as Record<string, string>;
      received.push({ body: String(init.body), signature: headers["Nidus-Signature"]!, event: headers["Nidus-Event"]! });
      return new Response("", { status });
    });

    await makeAsset(admin, "HOOK-1");
    vi.advanceTimersByTime(1000);
    await t.finishInProgressScheduledFunctions();
    expect(received).toHaveLength(1);
    const first = received[0]!;
    expect(first.event).toBe("asset.created");
    expect(JSON.parse(first.body)).toMatchObject({ event: "asset.created", entity: { type: "assets" } });
    const [, t1, v1] = /^t=(\d+),v1=([0-9a-f]+)$/.exec(first.signature)!;
    expect(await signWebhook(secret, Number(t1), first.body)).toBe(v1);

    // The 500 is retried; the retry succeeds.
    status = 200;
    vi.advanceTimersByTime(31_000);
    await t.finishInProgressScheduledFunctions();
    expect(received.length).toBeGreaterThanOrEqual(2);
    const endpoints = await admin.query(api.publicApi.listWebhooks, {});
    expect(endpoints.endpoints[0]!.recent[0]).toMatchObject({ status: "sent", attempts: 2 });
    expect(JSON.stringify(endpoints)).not.toContain(secret);
  });

  test("with ITAM_SECRETS_KEY set, the signing secret is stored sealed and opens to the value shown once", async () => {
    process.env.ITAM_SECRETS_KEY = bytesToBase64Url(new Uint8Array(32).fill(7));
    try {
      const { t, admin } = await bootTwoCompanies(["api"]);
      const { endpointId, secret } = await admin.mutation(api.publicApi.createWebhook, {
        url: "https://hooks.example.com/sealed",
        events: ["asset.created"],
      });
      const row = await t.run(async (ctx) => await ctx.db.get(endpointId));
      expect(row!.secret.startsWith("enc:v2:")).toBe(true);
      expect(row!.secret).not.toContain(secret);
      expect(openSecret(row!.secret, "integration", row!.tenantId)).toBe(secret);
      expect(JSON.stringify(await admin.query(api.publicApi.listWebhooks, {}))).not.toContain(secret);
    } finally {
      delete process.env.ITAM_SECRETS_KEY;
    }
  });

  test("no endpoints or module off: nothing is queued", async () => {
    const { t, admin } = await bootTwoCompanies();
    await makeAsset(admin, "NOHOOK-1");
    expect(await t.run(async (ctx) => (await ctx.db.query("webhookDeliveries").collect()).length)).toBe(0);
    await expect(admin.query(api.publicApi.listWebhooks, {})).rejects.toThrow(/turned off/i);
  });
});

describe("API writes", () => {
  test("create and patch assets with an assets.write key, attributed to the key's admin", async () => {
    const { t, admin, userId } = await bootTwoCompanies(["api"]);
    await admin.mutation(api.categories.create, { name: "Laptops", kind: "asset" });
    const readOnly = await admin.mutation(api.publicApi.createKey, { name: "BI", scopes: ["assets.read"] });
    const writer = await admin.mutation(api.publicApi.createKey, { name: "Procurement", scopes: ["assets.read", "assets.write"] });
    expect(await t.mutation(internal.publicApi.write, { keyId: readOnly.keyId, method: "POST", body: {} })).toMatchObject({ status: 403 });

    const created = await t.mutation(internal.publicApi.write, {
      keyId: writer.keyId,
      method: "POST",
      body: { assetTag: "api-100", name: "MacBook Air", category: "laptops", serials: ["C02API100"], purchaseDate: "2026-11-01", warrantyExpires: "2029-11-01" },
    });
    expect(created).toMatchObject({ status: 201, body: { assetTag: "API-100", serials: ["C02API100"], status: "in_stock", category: "Laptops" } });
    await expect(t.mutation(internal.publicApi.write, { keyId: writer.keyId, method: "POST", body: { assetTag: "API-100", name: "Dup", category: "Laptops" } })).rejects.toThrow(/already used/);
    await expect(t.mutation(internal.publicApi.write, { keyId: writer.keyId, method: "POST", body: { assetTag: "X-1", name: "X", category: "Nope" } })).rejects.toThrow(/category/);

    const patched = await t.mutation(internal.publicApi.write, { keyId: writer.keyId, method: "PATCH", id: "api-100", body: { name: "MacBook Air 13", status: "in_repair", notes: "Keyboard" } });
    expect(patched).toMatchObject({ status: 200, body: { name: "MacBook Air 13", status: "in_repair", serials: ["C02API100"] } });

    const audit = await t.run(async (ctx) => (await ctx.db.query("auditEvents").collect()).filter((row) => row.action.startsWith("catalog.asset_")));
    expect(audit.every((row) => row.actorUserId === undefined || row.metadataJson?.includes('"via":"api"'))).toBe(true);
    expect(audit[0]!.actorUserId).toBe(await userId("ba-admin"));
  });

  test("a key loses its writes when the admin who made it is demoted, or the company is suspended", async () => {
    const { t, admin, userId } = await bootTwoCompanies(["api"]);
    const writer = await admin.mutation(api.publicApi.createKey, { name: "Procurement", scopes: ["assets.read", "assets.write"] });
    const body = { assetTag: "API-200", name: "MacBook Pro", category: "Laptops" };
    const adminId = await userId("ba-admin");
    const grants = await t.run(async (ctx) => {
      const viewerRole = (await ctx.db.query("roles").withIndex("by_key", (q) => q.eq("key", "viewer")).unique())!;
      const rows = await ctx.db.query("userRoleGrants").withIndex("by_user", (q) => q.eq("userId", adminId)).collect();
      for (const row of rows) await ctx.db.patch(row._id, { roleId: viewerRole._id });
      return rows;
    });
    expect(grants.length).toBeGreaterThan(0);
    expect(await t.mutation(internal.publicApi.write, { keyId: writer.keyId, method: "POST", body })).toMatchObject({ status: 403 });

    // Admin again, but the company is suspended.
    await t.run(async (ctx) => {
      for (const row of grants) await ctx.db.patch(row._id, { roleId: row.roleId });
      const user = (await ctx.db.get(adminId))!;
      await ctx.db.patch(user.tenantId, { status: "suspended" } as never);
    });
    expect(await t.mutation(internal.publicApi.write, { keyId: writer.keyId, method: "POST", body })).toMatchObject({ status: 403, body: { error: expect.stringMatching(/suspended/) } });
  });
});
