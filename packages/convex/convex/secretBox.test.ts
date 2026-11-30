/// <reference types="vite/client" />
import { xchacha20poly1305 } from "@noble/ciphers/chacha.js";
import { bytesToBase64Url } from "@itam/shared";
import { convexTest } from "convex-test";
import { afterEach, beforeEach, describe, expect, test } from "vitest";
import { internal } from "./_generated/api";
import { isSealed, openSecret, sealSecret } from "./lib/secretBox";
import { resolveAi } from "./lib/aiConfig";
import schema from "./schema";

const modules = import.meta.glob(["./**/*.ts", "!./**/*.test.ts", "!./auth.ts", "!./auth.config.ts", "!./convex.config.ts", "!./http.ts", "!./entra.ts"]);
const KEY = bytesToBase64Url(new Uint8Array(32).fill(9));

beforeEach(() => {
  delete process.env.ITAM_SECRETS_KEY;
});

afterEach(() => {
  delete process.env.ITAM_SECRETS_KEY;
  delete process.env.SITE_URL;
});

/** A v1 value (purpose only), as stored before company binding. */
function sealV1(value: string, purpose: string) {
  const nonce = new Uint8Array(24).fill(1);
  const key = new Uint8Array(32).fill(9);
  const sealed = xchacha20poly1305(key, nonce, new TextEncoder().encode(purpose)).encrypt(new TextEncoder().encode(value));
  const out = new Uint8Array(24 + sealed.length);
  out.set(nonce, 0);
  out.set(sealed, 24);
  return `enc:v1:${bytesToBase64Url(out)}`;
}

describe("secrets at rest", () => {
  test("seals with the key, opens back, and binds the purpose and the company", () => {
    process.env.ITAM_SECRETS_KEY = KEY;
    const sealed = sealSecret("entra-client-secret", "integration", "company-a");
    expect(isSealed(sealed)).toBe(true);
    expect(sealed.startsWith("enc:v2:")).toBe(true);
    expect(sealed).not.toContain("entra-client-secret");
    expect(openSecret(sealed, "integration", "company-a")).toBe("entra-client-secret");
    expect(() => openSecret(sealed, "totp", "company-a")).toThrow(/could not be decrypted/);
    // Copied into another company's row, it does not open.
    expect(() => openSecret(sealed, "integration", "company-b")).toThrow(/could not be decrypted/);
    expect(() => openSecret(sealed, "integration", undefined)).toThrow(/scope/);
    // Legacy plaintext still reads.
    expect(openSecret("plain-value", "integration", "company-a")).toBe("plain-value");
  });

  test("a typed value that looks sealed is sealed as data, never trusted", () => {
    process.env.ITAM_SECRETS_KEY = KEY;
    const fake = "enc:v1:AAAA";
    const sealed = sealSecret(fake, "integration", "company-a");
    expect(sealed).not.toBe(fake);
    expect(openSecret(sealed, "integration", "company-a")).toBe(fake);
  });

  test("v1 values still open", () => {
    process.env.ITAM_SECRETS_KEY = KEY;
    expect(openSecret(sealV1("old-secret", "integration"), "integration", "company-a")).toBe("old-secret");
  });

  test("without a key: plaintext only on a loopback or unset site URL; sealed ones fail loudly", () => {
    expect(sealSecret("plain", "ai_key", "company-a")).toBe("plain");
    process.env.SITE_URL = "http://acme.nidus.localhost:3000";
    expect(sealSecret("plain", "ai_key", "company-a")).toBe("plain");
    process.env.SITE_URL = "https://nidus.sh";
    expect(() => sealSecret("plain", "ai_key", "company-a")).toThrow(/ITAM_SECRETS_KEY/);
    process.env.ITAM_SECRETS_KEY = KEY;
    const sealed = sealSecret("sk-ant-123", "ai_key", "company-a");
    delete process.env.ITAM_SECRETS_KEY;
    expect(() => openSecret(sealed, "ai_key", "company-a")).toThrow(/ITAM_SECRETS_KEY/);
  });

  test("encryptExisting seals old rows and reads keep working", async () => {
    const t = convexTest(schema, modules);
    const tenantId = await t.run(async (ctx) =>
      ctx.db.insert("tenants", { name: "Acme", slug: "acme", brandName: "Acme", primaryColor: "#000000", accentColor: "#000000", status: "active", createdAt: 1, updatedAt: 1 } as never),
    );
    const id = await t.run(async (ctx) =>
      ctx.db.insert("aiSettings", {
        tenantId,
        provider: "anthropic",
        model: "",
        invoiceReading: true,
        apiKey: "sk-ant-legacy",
        apiKeyProvider: "anthropic",
        apiKeyLast4: "gacy",
        updatedAt: 1,
      } as never),
    );
    await expect(t.mutation(internal.secrets.encryptExisting, { table: "aiSettings" })).rejects.toThrow(/ITAM_SECRETS_KEY/);
    process.env.ITAM_SECRETS_KEY = KEY;
    expect(await t.mutation(internal.secrets.encryptExisting, { table: "aiSettings" })).toMatchObject({ sealed: 1, done: true });
    expect(await t.mutation(internal.secrets.encryptExisting, { table: "aiSettings" })).toMatchObject({ sealed: 0 });
    const row = await t.run(async (ctx) => ctx.db.get(id));
    expect(isSealed((row as { apiKey: string }).apiKey)).toBe(true);
    const resolved = resolveAi(row as never);
    expect(resolved.enabled && resolved.call.apiKey).toBe("sk-ant-legacy");

    // A v1 value is rewritten as v2, bound to its company.
    await t.run(async (ctx) => ctx.db.patch(id, { apiKey: sealV1("sk-ant-v1", "ai_key") } as never));
    expect(await t.mutation(internal.secrets.encryptExisting, { table: "aiSettings" })).toMatchObject({ sealed: 1 });
    const upgraded = (await t.run(async (ctx) => ctx.db.get(id))) as { apiKey: string };
    expect(upgraded.apiKey.startsWith("enc:v2:")).toBe(true);
    expect(openSecret(upgraded.apiKey, "ai_key", tenantId)).toBe("sk-ant-v1");
  });
});
