/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { describe, expect, test } from "vitest";
import { api, internal } from "./_generated/api";
import { createAuth, loadMicrosoftProviderOptions } from "./auth";
import schema from "./schema";
import { openSecret } from "./lib/secretBox";

const modules = import.meta.glob([
  "./**/*.ts",
  "!./**/*.test.ts",
  "!./auth.ts",
  "!./auth.config.ts",
  "!./convex.config.ts",
  "!./http.ts",
  "!./entra.ts",
]);

const ENV_TENANT = "11111111-1111-1111-1111-111111111111";
const STORED_TENANT = "44444444-4444-4444-4444-444444444444";
const ENV_CLIENT = "66666666-6666-6666-6666-666666666666";
const STORED_CLIENT = "55555555-5555-5555-5555-555555555555";
const ADMIN_GROUP = "22222222-2222-2222-2222-222222222222";
const VIEWER_GROUP = "33333333-3333-3333-3333-333333333333";
const ADMIN_OID = "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa";
const VIEWER_OID = "bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb";
const ENV_SECRET = "env-secret-UNIQUE-ENV1";
const STORED_SECRET = "stored-secret-UNIQUE-DB99";
const ROTATED_SECRET = "rotated-secret-UNIQUE-ZZ77";
const ENV_KEYS = [
  "MICROSOFT_TENANT_ID",
  "MICROSOFT_CLIENT_ID",
  "MICROSOFT_CLIENT_SECRET",
  "SITE_URL",
  "BETTER_AUTH_SECRET",
  "ITAM_BOOTSTRAP_ADMIN_GROUP_ID",
  "ITAM_LOCAL_DEV_BYPASS",
] as const;

function restoreEnv() {
  const saved = new Map<string, string | undefined>();
  for (const key of ENV_KEYS) {
    saved.set(key, process.env[key]);
  }
  return () => {
    for (const [key, value] of saved) {
      if (value === undefined) {
        delete process.env[key];
      } else {
        process.env[key] = value;
      }
    }
  };
}

async function bootAdmin() {
  process.env.MICROSOFT_TENANT_ID = ENV_TENANT;
  process.env.ITAM_BOOTSTRAP_ADMIN_GROUP_ID = ADMIN_GROUP;
  const t = convexTest(schema, modules);
  await t.mutation(api.authz.ensureSystemRoles, {});
  await t.mutation(internal.authz.applyDirectorySync, {
    betterAuthUserId: "ba-admin",
    entraObjectId: ADMIN_OID,
    entraTenantId: ENV_TENANT,
    displayName: "Ada Admin",
    groupIds: [ADMIN_GROUP],
    source: "graph",
  });
  return { t, admin: t.withIdentity({ subject: "ba-admin", name: "Ada Admin" }) };
}

describe("entra settings", () => {
  test("denies anyone without admin.access", async () => {
    const restore = restoreEnv();
    try {
      const { t, admin } = await bootAdmin();
      await expect(t.query(api.entraConfig.getSettings, {})).rejects.toThrow(/Sign in required/);
      await expect(
        t.mutation(api.entraConfig.updateSettings, {
          tenantId: STORED_TENANT,
          clientId: STORED_CLIENT,
          clientSecret: STORED_SECRET,
        }),
      ).rejects.toThrow(/Sign in required/);

      await admin.mutation(api.authz.upsertGroupMapping, {
        entraGroupObjectId: VIEWER_GROUP,
        roleKey: "viewer",
      });
      await t.mutation(internal.authz.applyDirectorySync, {
        betterAuthUserId: "ba-viewer",
        entraObjectId: VIEWER_OID,
        entraTenantId: ENV_TENANT,
        displayName: "Vera Viewer",
        groupIds: [VIEWER_GROUP],
        source: "token",
      });
      const viewer = t.withIdentity({ subject: "ba-viewer", name: "Vera Viewer" });
      await expect(viewer.query(api.entraConfig.getSettings, {})).rejects.toThrow(
        /Missing permission/,
      );
      await expect(
        viewer.mutation(api.entraConfig.updateSettings, {
          tenantId: STORED_TENANT,
          clientId: STORED_CLIENT,
          clientSecret: STORED_SECRET,
        }),
      ).rejects.toThrow(/Missing permission/);
    } finally {
      restore();
    }
  });

  test("admin can save settings and the secret stays out of queries and audit", async () => {
    const restore = restoreEnv();
    try {
      process.env.SITE_URL = "http://127.0.0.1:43123/";
      process.env.MICROSOFT_CLIENT_ID = ENV_CLIENT;
      process.env.MICROSOFT_CLIENT_SECRET = ENV_SECRET;
      const { t, admin } = await bootAdmin();

      await expect(
        admin.mutation(api.entraConfig.updateSettings, {
          tenantId: "common",
          clientId: STORED_CLIENT,
          clientSecret: STORED_SECRET,
        }),
      ).rejects.toThrow(/organization directory GUID/);
      await expect(
        admin.mutation(api.entraConfig.updateSettings, {
          tenantId: STORED_TENANT,
          clientId: "Finance App",
          clientSecret: STORED_SECRET,
        }),
      ).rejects.toThrow(/GUID/);
      await expect(
        admin.mutation(api.entraConfig.updateSettings, {
          tenantId: STORED_TENANT,
          clientId: STORED_CLIENT,
        }),
      ).rejects.toThrow(/client secret/);
      await expect(
        admin.mutation(api.entraConfig.updateSettings, {
          tenantId: STORED_TENANT,
          clientId: STORED_CLIENT,
          clientSecret: STORED_SECRET,
          authority: "https://evil.example",
        }),
      ).rejects.toThrow(/Authority/);

      const saved = await admin.mutation(api.entraConfig.updateSettings, {
        tenantId: STORED_TENANT,
        clientId: STORED_CLIENT,
        clientSecret: STORED_SECRET,
        scopes: [
          "openid",
          "profile",
          "email",
          "offline_access",
          "User.Read",
          "GroupMember.Read.All",
        ],
      });
      expect(saved.clientSecretChange).toBe("set");
      expect(saved.clientSecretLast4).toBe("DB99");
      expect(JSON.stringify(saved)).not.toContain(STORED_SECRET);

      const view = await admin.query(api.entraConfig.getSettings, {});
      expect(view.source).toBe("database");
      expect(view.tenantId).toBe(STORED_TENANT);
      expect(view.clientId).toBe(STORED_CLIENT);
      expect(view.clientSecretConfigured).toBe(true);
      expect(view.clientSecretLast4).toBe("DB99");
      expect(view.redirectUri).toBe("http://127.0.0.1:43123/api/auth/callback/microsoft");
      expect(view.authority).toBe("https://login.microsoftonline.com");
      expect(JSON.stringify(view)).not.toContain(STORED_SECRET);
      expect(JSON.stringify(view)).not.toContain(ENV_SECRET);
      expect(view).not.toHaveProperty("clientSecret");
      expect(view).not.toHaveProperty("secretValue");

      const runtime = await t.query(internal.entraConfig.readRuntime, {});
      expect(runtime).toMatchObject({
        tenantId: STORED_TENANT,
        clientId: STORED_CLIENT,
        clientSecret: STORED_SECRET,
      });
      expect(runtime?.tenantId).not.toBe(ENV_TENANT);

      const effective = await t.query(internal.entraConfig.readEffectiveTenant, {});
      expect(effective).toEqual({ status: "ready", tenantId: STORED_TENANT });

      const kept = await admin.mutation(api.entraConfig.updateSettings, {
        tenantId: STORED_TENANT,
        clientId: STORED_CLIENT,
        clientSecret: "   ",
      });
      expect(kept.clientSecretChange).toBe("unchanged");
      expect(kept.clientSecretLast4).toBe("DB99");

      const rotated = await admin.mutation(api.entraConfig.updateSettings, {
        tenantId: STORED_TENANT,
        clientId: STORED_CLIENT,
        clientSecret: ROTATED_SECRET,
      });
      expect(rotated.clientSecretChange).toBe("set");
      expect(rotated.clientSecretLast4).toBe("ZZ77");
      expect(JSON.stringify(rotated)).not.toContain(ROTATED_SECRET);

      const stored = await t.run(async (ctx) => {
        const rows = await ctx.db
          .query("integrationConfigs")
          .withIndex("by_provider", (q) => q.eq("provider", "entra"))
          .take(5);
        return rows[0] ?? null;
      });
      expect(openSecret(stored?.secretValue, "integration", stored?.tenantId)).toBe(ROTATED_SECRET);
      expect(stored?.settingsJson).not.toContain(STORED_SECRET);
      expect(stored?.settingsJson).not.toContain(ROTATED_SECRET);
      expect(stored?.settingsJson).not.toContain(ENV_SECRET);

      const audits = await t.run(async (ctx) => {
        return await ctx.db.query("auditEvents").take(30);
      });
      const entraAudits = audits
        .filter((event) => event.action === "admin.entra_settings_updated")
        .sort((left, right) => left.createdAt - right.createdAt);
      expect(entraAudits.length).toBeGreaterThanOrEqual(3);
      const auditText = JSON.stringify(entraAudits);
      expect(auditText).not.toContain(STORED_SECRET);
      expect(auditText).not.toContain(ROTATED_SECRET);
      expect(auditText).not.toContain(ENV_SECRET);
      expect(auditText).toContain("DB99");
      expect(auditText).toContain("ZZ77");
      expect(entraAudits.map((event) => event.metadataJson)).toEqual([
        '{"clientSecretChange":"set"}',
        '{"clientSecretChange":"unchanged"}',
        '{"clientSecretChange":"set"}',
      ]);
      const first = entraAudits[0];
      expect(first?.beforeJson).toBeUndefined();
      const rotation = entraAudits[entraAudits.length - 1];
      expect(rotation?.beforeJson).toContain("DB99");
      expect(rotation?.afterJson).toContain("ZZ77");
      expect(rotation?.metadataJson).toContain("set");

      await admin.mutation(api.authz.upsertGroupMapping, {
        entraGroupObjectId: VIEWER_GROUP,
        roleKey: "viewer",
      });
      const mappings = await admin.query(api.authz.listGroupMappings, {});
      const viewerMapping = mappings.mappings.find(
        (mapping) => mapping.entraGroupObjectId === VIEWER_GROUP,
      );
      expect(viewerMapping?.entraTenantId).toBe(STORED_TENANT);

      await expect(
        t.mutation(internal.authz.applyDirectorySync, {
          betterAuthUserId: "ba-old-tenant",
          entraObjectId: "dddddddd-dddd-dddd-dddd-dddddddddddd",
          entraTenantId: ENV_TENANT,
          displayName: "Old Tenant",
          groupIds: [],
          source: "graph",
        }),
      ).rejects.toThrow(/tenant/);
      await t.mutation(internal.authz.applyDirectorySync, {
        betterAuthUserId: "ba-new-tenant",
        entraObjectId: "eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee",
        entraTenantId: STORED_TENANT,
        displayName: "New Tenant",
        groupIds: [],
        source: "token",
      });
    } finally {
      restore();
    }
  });

  test("uses environment Microsoft settings only when nothing is saved", async () => {
    const restore = restoreEnv();
    try {
      process.env.MICROSOFT_CLIENT_ID = ENV_CLIENT;
      process.env.MICROSOFT_CLIENT_SECRET = ENV_SECRET;
      process.env.SITE_URL = "http://127.0.0.1:43123";
      const { t, admin } = await bootAdmin();
      const view = await admin.query(api.entraConfig.getSettings, {});
      expect(view.source).toBe("environment");
      expect(view.tenantId).toBe(ENV_TENANT);
      expect(view.clientId).toBe(ENV_CLIENT);
      expect(view.clientSecretLast4).toBe("ENV1");
      expect(JSON.stringify(view)).not.toContain(ENV_SECRET);
      const runtime = await t.query(internal.entraConfig.readRuntime, {});
      expect(runtime?.clientSecret).toBe(ENV_SECRET);
      expect(runtime?.tenantId).toBe(ENV_TENANT);
    } finally {
      restore();
    }
  });

  test("createAuth uses stored config when the runtime query returns it", async () => {
    const restore = restoreEnv();
    try {
      process.env.SITE_URL = "http://127.0.0.1:43123";
      process.env.BETTER_AUTH_SECRET = "test-better-auth-secret-value-32ch";
      process.env.MICROSOFT_TENANT_ID = ENV_TENANT;
      process.env.MICROSOFT_CLIENT_ID = ENV_CLIENT;
      process.env.MICROSOFT_CLIENT_SECRET = ENV_SECRET;
      const stored = {
        tenantId: STORED_TENANT,
        clientId: STORED_CLIENT,
        clientSecret: STORED_SECRET,
        authority: "https://login.microsoftonline.com",
        scopes: [
          "openid",
          "profile",
          "email",
          "offline_access",
          "User.Read",
          "GroupMember.Read.All",
        ],
      };
      const ctx = {
        runQuery: async () => stored,
      };
      const loaded = await loadMicrosoftProviderOptions(ctx as never, false);
      expect(loaded.clientId).toBe(STORED_CLIENT);
      expect(loaded.clientSecret).toBe(STORED_SECRET);
      expect(loaded.tenantId).toBe(STORED_TENANT);

      const auth = createAuth(ctx as never);
      void auth.$context.catch(() => undefined);
      const provider = auth.options.socialProviders?.microsoft;
      expect(typeof provider).toBe("function");
      if (typeof provider !== "function") {
        return;
      }
      const resolved = await provider();
      expect(resolved.clientId).toBe(STORED_CLIENT);
      expect(resolved.clientSecret).toBe(STORED_SECRET);
      expect(resolved.tenantId).toBe(STORED_TENANT);
      expect(resolved.clientSecret).not.toBe(ENV_SECRET);

      // Unconfigured Entra resolves the inert placeholder instead of
      // throwing, so unrelated auth routes keep working (see authNoEntra).
      const unconfigured = await loadMicrosoftProviderOptions(
        { runQuery: async () => null } as never,
        false,
      );
      expect(unconfigured.clientId).toBe("unconfigured");
      expect(unconfigured.tenantId).toBe("00000000-0000-0000-0000-000000000000");
    } finally {
      restore();
    }
  });

  test("static registration keeps placeholders when Microsoft settings are absent", async () => {
    const restore = restoreEnv();
    try {
      delete process.env.SITE_URL;
      delete process.env.BETTER_AUTH_SECRET;
      delete process.env.MICROSOFT_TENANT_ID;
      delete process.env.MICROSOFT_CLIENT_ID;
      delete process.env.MICROSOFT_CLIENT_SECRET;
      const auth = createAuth({} as never);
      void auth.$context.catch(() => undefined);
      const provider = auth.options.socialProviders?.microsoft;
      expect(typeof provider).toBe("function");
      if (typeof provider !== "function") {
        return;
      }
      const resolved = await provider();
      expect(resolved.tenantId).toBe("00000000-0000-0000-0000-000000000000");
      expect(resolved.clientId).toBe("unconfigured");
      expect(resolved.clientSecret).toBe("unconfigured");
    } finally {
      restore();
    }
  });
});
