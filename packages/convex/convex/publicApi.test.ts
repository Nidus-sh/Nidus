import { sha256Hex } from "@itam/shared";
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
    for (let index = 0; index < 120; index += 1) await t.mutation(internal.publicApi.authorize, { keyHash });
    expect(await t.mutation(internal.publicApi.authorize, { keyHash })).toMatchObject({ ok: false, status: 429 });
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

  test("no endpoints or module off: nothing is queued", async () => {
    const { t, admin } = await bootTwoCompanies();
    await makeAsset(admin, "NOHOOK-1");
    expect(await t.run(async (ctx) => (await ctx.db.query("webhookDeliveries").collect()).length)).toBe(0);
    await expect(admin.query(api.publicApi.listWebhooks, {})).rejects.toThrow(/turned off/i);
  });
});
