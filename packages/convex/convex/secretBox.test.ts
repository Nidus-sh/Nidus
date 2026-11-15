/// <reference types="vite/client" />
import { bytesToBase64Url } from "@itam/shared";
import { convexTest } from "convex-test";
import { afterEach, describe, expect, test } from "vitest";
import { internal } from "./_generated/api";
import { isSealed, openSecret, sealSecret } from "./lib/secretBox";
import { resolveAi } from "./lib/aiConfig";
import schema from "./schema";

const modules = import.meta.glob(["./**/*.ts", "!./**/*.test.ts", "!./auth.ts", "!./auth.config.ts", "!./convex.config.ts", "!./http.ts", "!./entra.ts"]);
const KEY = bytesToBase64Url(new Uint8Array(32).fill(9));

afterEach(() => {
  delete process.env.ITAM_SECRETS_KEY;
});

describe("secrets at rest", () => {
  test("seals with the key, opens back, and binds the purpose", () => {
    process.env.ITAM_SECRETS_KEY = KEY;
    const sealed = sealSecret("entra-client-secret", "integration");
    expect(isSealed(sealed)).toBe(true);
    expect(sealed).not.toContain("entra-client-secret");
    expect(sealSecret(sealed, "integration")).toBe(sealed);
    expect(openSecret(sealed, "integration")).toBe("entra-client-secret");
    expect(() => openSecret(sealed, "totp")).toThrow(/could not be decrypted/);
    // Legacy plaintext still reads.
    expect(openSecret("plain-value", "integration")).toBe("plain-value");
  });

  test("without a key values stay as they are, and sealed ones fail loudly", () => {
    expect(sealSecret("plain", "ai_key")).toBe("plain");
    process.env.ITAM_SECRETS_KEY = KEY;
    const sealed = sealSecret("sk-ant-123", "ai_key");
    delete process.env.ITAM_SECRETS_KEY;
    expect(() => openSecret(sealed, "ai_key")).toThrow(/ITAM_SECRETS_KEY/);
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
  });
});
