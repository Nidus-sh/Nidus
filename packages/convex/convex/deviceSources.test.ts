import { afterEach, describe, expect, test, vi } from "vitest";
import { bootTwoCompanies } from "../test/kit";
import { api, internal } from "./_generated/api";
import {
  googleAssertion,
  parseGoogleChromeDevices,
  parseJamfComputers,
  parseJamfMobileDevices,
  parseKandjiDevices,
} from "./lib/mdmFetch";
import { cleanMdmSecret, kandjiApiOrigin, publicHttpsOrigin } from "./lib/mdmSources";

afterEach(() => {
  vi.unstubAllGlobals();
  delete process.env.ITAM_DISCOVERY_DRY_RUN;
});

describe("device source parsing", () => {
  test("Jamf computers and mobile devices", () => {
    const computers = parseJamfComputers({
      totalCount: 1,
      results: [
        {
          id: "17",
          general: { name: "Ada's MacBook" },
          hardware: { serialNumber: "C02XYZ", make: "Apple", model: "MacBook Air" },
          operatingSystem: { name: "macOS", version: "15.1" },
          userAndLocation: { email: "ada@contoso.example" },
        },
        { general: { name: "no id" } },
      ],
    });
    expect(computers.devices).toEqual([
      {
        externalId: "computer-17",
        name: "Ada's MacBook",
        nameFromDevice: true,
        serialRaw: "C02XYZ",
        manufacturer: "Apple",
        model: "MacBook Air",
        operatingSystem: "macOS 15.1",
        userPrincipalName: "ada@contoso.example",
      },
    ]);
    const mobile = parseJamfMobileDevices({ totalCount: 1, results: [{ id: 3, name: "iPad 3", serialNumber: "DMP1", model: "iPad Pro", osVersion: "18.1" }] });
    expect(mobile.devices[0]).toMatchObject({ externalId: "mobile-3", serialRaw: "DMP1", operatingSystem: "iOS 18.1" });
  });

  test("Kandji and Google", () => {
    expect(
      parseKandjiDevices([{ device_id: "abc", device_name: "Mac-1", serial_number: "S1", model: "Mac mini", platform: "Mac", os_version: "15.0", user: { email: "x@y.z" } }]),
    ).toEqual([
      { externalId: "abc", name: "Mac-1", nameFromDevice: true, serialRaw: "S1", manufacturer: "Apple", model: "Mac mini", operatingSystem: "Mac 15.0", userPrincipalName: "x@y.z" },
    ]);
    expect(parseKandjiDevices({ not: "a list" })).toEqual([]);
    const google = parseGoogleChromeDevices({
      chromeosdevices: [{ deviceId: "g1", serialNumber: "5CD1", model: "Chromebook 314", annotatedAssetId: "CB-22", osVersion: "130", annotatedUser: "kid@school.example" }],
      nextPageToken: "next",
    });
    expect(google.nextPageToken).toBe("next");
    expect(google.devices[0]).toMatchObject({ externalId: "g1", name: "CB-22", operatingSystem: "ChromeOS 130", userPrincipalName: "kid@school.example" });
  });

  test("saved URLs must be public https names", () => {
    expect(publicHttpsOrigin("https://contoso.jamfcloud.com/")).toBe("https://contoso.jamfcloud.com");
    expect(publicHttpsOrigin("http://contoso.jamfcloud.com")).toBeNull();
    expect(publicHttpsOrigin("https://10.0.0.5")).toBeNull();
    expect(publicHttpsOrigin("https://localhost")).toBeNull();
    expect(publicHttpsOrigin("https://jamf.corp.internal")).toBeNull();
    expect(publicHttpsOrigin("https://user:pw@contoso.jamfcloud.com")).toBeNull();
    expect(kandjiApiOrigin("https://contoso.api.kandji.io")).toBe("https://contoso.api.kandji.io");
    expect(kandjiApiOrigin("https://contoso.api.eu.kandji.io")).toBe("https://contoso.api.eu.kandji.io");
    expect(kandjiApiOrigin("https://evil.example")).toBeNull();
  });

  test("the Google service-account assertion is a verifiable RS256 JWT", async () => {
    const pair = await crypto.subtle.generateKey(
      { name: "RSASSA-PKCS1-v1_5", modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256" },
      true,
      ["sign", "verify"],
    );
    const pkcs8 = new Uint8Array(await crypto.subtle.exportKey("pkcs8", pair.privateKey));
    const pem = `-----BEGIN PRIVATE KEY-----\n${btoa(String.fromCharCode(...pkcs8))}\n-----END PRIVATE KEY-----\n`;
    expect(cleanMdmSecret("google", JSON.stringify({ private_key: pem }))).toBe(pem.trim());
    const jwt = await googleAssertion(
      { provider: "google", customerId: "my_customer", adminEmail: "admin@school.example", serviceAccountEmail: "nidus@p.iam.gserviceaccount.com", privateKeyPem: pem },
      1_700_000_000,
    );
    const [header, claims, signature] = jwt.split(".");
    const decode = (part: string) => Uint8Array.from(atob(part.replace(/-/g, "+").replace(/_/g, "/")), (char) => char.charCodeAt(0));
    expect(JSON.parse(new TextDecoder().decode(decode(claims!)))).toMatchObject({ sub: "admin@school.example", exp: 1_700_003_600 });
    const ok = await crypto.subtle.verify("RSASSA-PKCS1-v1_5", pair.publicKey, decode(signature!), new TextEncoder().encode(`${header}.${claims}`));
    expect(ok).toBe(true);
  });
});

describe("Kandji sync end to end", () => {
  test("saved settings sync devices into the Discovery queue", async () => {
    const { t, admin, viewer } = await bootTwoCompanies();
    await expect(viewer.query(api.deviceSources.getSettings, {})).rejects.toThrow();
    await expect(
      admin.mutation(api.deviceSources.saveSettings, { provider: "kandji", enabled: true, fields: { apiUrl: "https://evil.example" }, secret: "token-12345678" }),
    ).rejects.toThrow(/Kandji API URL/);
    await admin.mutation(api.deviceSources.saveSettings, {
      provider: "kandji",
      enabled: true,
      fields: { apiUrl: "https://contoso.api.kandji.io" },
      secret: "token-12345678",
    });
    const settings = await admin.query(api.deviceSources.getSettings, {});
    const kandji = settings.settings.find((row) => row.provider === "kandji")!;
    expect(kandji).toMatchObject({ enabled: true, secretConfigured: true, secretLast4: "5678", fields: { apiUrl: "https://contoso.api.kandji.io" } });
    expect(JSON.stringify(settings)).not.toContain("token-12345678");

    const calls: string[] = [];
    vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
      calls.push(url);
      expect((init?.headers as Record<string, string>).Authorization).toBe("Bearer token-12345678");
      return new Response(
        JSON.stringify([{ device_id: "k-1", device_name: "KANDJI-MAC", serial_number: "KSER1", model: "MacBook Pro", platform: "Mac", os_version: "15.1" }]),
        { status: 200, headers: { "content-type": "application/json" } },
      );
    });
    const tenantId = await t.run(async (ctx) => (await ctx.db.query("integrationConfigs").withIndex("by_provider", (q) => q.eq("provider", "kandji")).first())!.tenantId);
    const result = await t.action(internal.discovery.syncProvider, { tenantId, provider: "kandji" });
    expect(result.ok).toBe(true);
    expect(calls[0]).toBe("https://contoso.api.kandji.io/api/v1/devices?limit=100&offset=0");
    const candidates = await t.run(async (ctx) => (await ctx.db.query("discoveryCandidates").collect()).filter((row) => row.source === "kandji"));
    expect(candidates).toHaveLength(1);
  });
});
