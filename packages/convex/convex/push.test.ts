import { afterEach, describe, expect, test } from "vitest";
import { bootTwoCompanies } from "../test/kit";
import { api, internal } from "./_generated/api";
import { apnsConfig, apnsPayload, apnsProviderToken, apnsTopic } from "./lib/apns";

const TOKEN = "a".repeat(64);

afterEach(() => {
  for (const key of ["APNS_KEY_ID", "APNS_TEAM_ID", "APNS_PRIVATE_KEY", "APNS_BUNDLE_ID"]) delete process.env[key];
});

describe("push devices", () => {
  test("register, move to a new user, and disable", async () => {
    const { t, admin, tech, userId } = await bootTwoCompanies();
    await expect(admin.mutation(api.push.registerDevice, { token: "nope", environment: "production" })).rejects.toThrow(/device token/);
    await admin.mutation(api.push.registerDevice, { token: TOKEN.toUpperCase(), environment: "sandbox" });
    await tech.mutation(api.push.registerDevice, { token: TOKEN, environment: "production" });
    const rows = await t.run(async (ctx) => ctx.db.query("pushDevices").collect());
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ token: TOKEN, environment: "production", userId: await userId("ba-tech") });
    await t.mutation(internal.push.disableTokens, { tokens: [TOKEN] });
    expect((await t.run(async (ctx) => ctx.db.query("pushDevices").first()))!.disabledAt).toBeTypeOf("number");
  });

  test("records the app's bundle id, and refuses one that is not a bundle id", async () => {
    const { t, admin } = await bootTwoCompanies();
    await expect(
      admin.mutation(api.push.registerDevice, { token: TOKEN, environment: "sandbox", bundleId: "not a bundle" }),
    ).rejects.toThrow(/bundle id/);
    await admin.mutation(api.push.registerDevice, { token: TOKEN, environment: "sandbox", bundleId: "sh.nidus.app.devbuild" });
    expect(await t.run(async (ctx) => ctx.db.query("pushDevices").first())).toMatchObject({
      environment: "sandbox",
      bundleId: "sh.nidus.app.devbuild",
    });
  });

  test("a device's own build is the topic when it is a sibling of the configured app", () => {
    const config = { keyId: "ABCDE12345", teamId: "TEAM123456", privateKeyPem: "", bundleId: "sh.nidus.app.prod" };
    expect(apnsTopic(config, null)).toBe("sh.nidus.app.prod");
    expect(apnsTopic(config, "sh.nidus.app.prod")).toBe("sh.nidus.app.prod");
    expect(apnsTopic(config, "sh.nidus.app.devbuild")).toBe("sh.nidus.app.devbuild");
    expect(apnsTopic(config, "com.other.app")).toBe("sh.nidus.app.prod");
    expect(apnsTopic(config, "sh.nidus.app.dev.extra")).toBe("sh.nidus.app.prod");
  });

  test("without APNs keys the channel is not configured", async () => {
    const { t } = await bootTwoCompanies();
    expect(apnsConfig()).toBeNull();
    expect(
      await t.action(internal.pushNode.sendApns, { devices: [{ token: TOKEN, environment: "production" }], title: "x", body: "y", href: null, notificationId: "n1" }),
    ).toEqual({ status: "not_configured", detail: "push" });
  });
});

describe("test notification", () => {
  test("reports the setup, then no device, for the signed-in person only", async () => {
    const { admin, tech } = await bootTwoCompanies();
    expect(await admin.action(api.pushNode.sendTest, {})).toEqual({ status: "not_configured", detail: "push" });
    const pair = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]);
    const pkcs8 = new Uint8Array(await crypto.subtle.exportKey("pkcs8", pair.privateKey));
    process.env.APNS_KEY_ID = "ABCDE12345";
    process.env.APNS_TEAM_ID = "TEAM123456";
    process.env.APNS_PRIVATE_KEY = `-----BEGIN PRIVATE KEY-----\\n${btoa(String.fromCharCode(...pkcs8))}\\n-----END PRIVATE KEY-----`;
    process.env.APNS_BUNDLE_ID = "sh.nidus.app.prod";
    // Another person's device is never a target.
    await tech.mutation(api.push.registerDevice, { token: TOKEN, environment: "sandbox" });
    expect(await admin.action(api.pushNode.sendTest, {})).toEqual({ status: "skipped", detail: "no_device" });
  });
});

describe("APNs provider token", () => {
  test("is an ES256 JWT that verifies with the key", async () => {
    const pair = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]);
    const pkcs8 = new Uint8Array(await crypto.subtle.exportKey("pkcs8", pair.privateKey));
    process.env.APNS_KEY_ID = "ABCDE12345";
    process.env.APNS_TEAM_ID = "TEAM123456";
    process.env.APNS_PRIVATE_KEY = `-----BEGIN PRIVATE KEY-----\\n${btoa(String.fromCharCode(...pkcs8))}\\n-----END PRIVATE KEY-----`;
    process.env.APNS_BUNDLE_ID = "sh.nidus.app.prod";
    const config = apnsConfig()!;
    expect(config.bundleId).toBe("sh.nidus.app.prod");
    const jwt = await apnsProviderToken(config, 1_700_000_000);
    const [header, claims, signature] = jwt.split(".");
    const decode = (part: string) => Uint8Array.from(atob(part.replace(/-/g, "+").replace(/_/g, "/")), (char) => char.charCodeAt(0));
    expect(JSON.parse(new TextDecoder().decode(decode(header!)))).toEqual({ alg: "ES256", kid: "ABCDE12345" });
    expect(JSON.parse(new TextDecoder().decode(decode(claims!)))).toEqual({ iss: "TEAM123456", iat: 1_700_000_000 });
    expect(decode(signature!).length).toBe(64);
    expect(
      await crypto.subtle.verify({ name: "ECDSA", hash: "SHA-256" }, pair.publicKey, decode(signature!), new TextEncoder().encode(`${header}.${claims}`)),
    ).toBe(true);
    expect(JSON.parse(apnsPayload({ title: "T", body: "B", href: "/assets/1", notificationId: "n" }))).toMatchObject({ aps: { alert: { title: "T", body: "B" } }, href: "/assets/1" });
  });
});
