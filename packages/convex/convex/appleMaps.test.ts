import { afterEach, describe, expect, test } from "vitest";
import { appleMapsConfig, AppleMapsError, drivingLegsMeters, resetAppleMapsTokenCache, signMapsAuthToken } from "./lib/appleMaps";

async function testKey() {
  const pair = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]);
  const pkcs8 = new Uint8Array(await crypto.subtle.exportKey("pkcs8", pair.privateKey));
  let binary = "";
  for (const byte of pkcs8) binary += String.fromCharCode(byte);
  const body = btoa(binary).match(/.{1,64}/g)!.join("\n");
  return { pem: `-----BEGIN PRIVATE KEY-----\n${body}\n-----END PRIVATE KEY-----`, publicKey: pair.publicKey };
}

function decode(part: string) {
  const padded = part.replace(/-/g, "+").replace(/_/g, "/");
  return Uint8Array.from(atob(padded + "=".repeat((4 - (padded.length % 4)) % 4)), (char) => char.charCodeAt(0));
}

afterEach(() => resetAppleMapsTokenCache());

describe("Apple Maps Server API (#103)", () => {
  test("config needs all three values, well formed, and unescapes the key", () => {
    const pem = "-----BEGIN PRIVATE KEY-----\\nabc\\n-----END PRIVATE KEY-----";
    expect(appleMapsConfig({})).toBeNull();
    expect(appleMapsConfig({ ITAM_APPLE_MAPS_TEAM_ID: "TEAM123456", ITAM_APPLE_MAPS_KEY_ID: "KEY1234567" })).toBeNull();
    expect(
      appleMapsConfig({ ITAM_APPLE_MAPS_TEAM_ID: " TEAM123456 ", ITAM_APPLE_MAPS_KEY_ID: "KEY1234567", ITAM_APPLE_MAPS_PRIVATE_KEY: pem }),
    ).toEqual({ teamId: "TEAM123456", keyId: "KEY1234567", privateKey: "-----BEGIN PRIVATE KEY-----\nabc\n-----END PRIVATE KEY-----" });
    expect(appleMapsConfig({ ITAM_APPLE_MAPS_TEAM_ID: "team", ITAM_APPLE_MAPS_KEY_ID: "KEY1234567", ITAM_APPLE_MAPS_PRIVATE_KEY: pem })).toBeNull();
    expect(appleMapsConfig({ ITAM_APPLE_MAPS_TEAM_ID: "TEAM123456", ITAM_APPLE_MAPS_KEY_ID: "KEY1234567", ITAM_APPLE_MAPS_PRIVATE_KEY: "abc" })).toBeNull();
  });

  test("the auth token is an ES256 JWT for server_api that verifies with the key", async () => {
    const { pem, publicKey } = await testKey();
    const token = await signMapsAuthToken({ teamId: "TEAM123456", keyId: "KEY1234567", privateKey: pem }, 1_000);
    const [header, payload, signature] = token.split(".");
    expect(JSON.parse(new TextDecoder().decode(decode(header!)))).toEqual({ alg: "ES256", kid: "KEY1234567", typ: "JWT" });
    expect(JSON.parse(new TextDecoder().decode(decode(payload!)))).toEqual({ iss: "TEAM123456", iat: 1_000, exp: 1_600, scope: "server_api" });
    const ok = await crypto.subtle.verify(
      { name: "ECDSA", hash: "SHA-256" },
      publicKey,
      decode(signature!),
      new TextEncoder().encode(`${header}.${payload}`),
    );
    expect(ok).toBe(true);
  });

  test("trades the token once, then asks for each leg", async () => {
    const { pem } = await testKey();
    const config = { teamId: "TEAM123456", keyId: "KEY1234567", privateKey: pem };
    const calls: string[] = [];
    const fetchImpl: typeof fetch = async (input) => {
      const url = new URL(String(input));
      calls.push(url.pathname);
      if (url.pathname === "/v1/token") return Response.json({ accessToken: "access", expiresInSeconds: 1800 });
      const meters = url.searchParams.get("origin") === "A" ? 1609.344 : 5000;
      expect(url.searchParams.get("transportType")).toBe("Automobile");
      return Response.json({ routes: [{ distanceMeters: meters }] });
    };
    expect(await drivingLegsMeters(config, ["A", "B", "C"], fetchImpl, 0)).toEqual([1609.344, 5000]);
    expect(await drivingLegsMeters(config, ["A", "B"], fetchImpl, 1_000)).toEqual([1609.344]);
    expect(calls).toEqual(["/v1/token", "/v1/directions", "/v1/directions", "/v1/directions"]);
  });

  test("failures are typed", async () => {
    const { pem } = await testKey();
    const config = { teamId: "TEAM123456", keyId: "KEY1234567", privateKey: pem };
    const refused: typeof fetch = async () => new Response("", { status: 401 });
    await expect(drivingLegsMeters(config, ["A", "B"], refused, 0)).rejects.toMatchObject({ kind: "auth" });
    const noRoute: typeof fetch = async (input) =>
      String(input).includes("/v1/token") ? Response.json({ accessToken: "x", expiresInSeconds: 1800 }) : Response.json({ routes: [] });
    await expect(drivingLegsMeters(config, ["A", "B"], noRoute, 0)).rejects.toBeInstanceOf(AppleMapsError);
    await expect(drivingLegsMeters(config, ["A", "B"], noRoute, 0)).rejects.toMatchObject({ kind: "no_route" });
    await expect(drivingLegsMeters({ ...config, privateKey: "not a key" }, ["A", "B"], noRoute, 10_000_000)).rejects.toMatchObject({
      kind: "auth",
    });
  });
});
