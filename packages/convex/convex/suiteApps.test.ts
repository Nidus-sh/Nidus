/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { describe, expect, test } from "vitest";
import { api, internal } from "./_generated/api";
import { totpCode } from "./lib/totp";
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

const OPERATOR = "ops@nidus.example";
const TENANT = "22222222-2222-4222-8222-222222222222";
const CLIENT = "33333333-3333-4333-8333-333333333333";
const ADMIN_OID = "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee";

async function readyOperator(t: ReturnType<typeof convexTest>) {
  process.env.ITAM_PLATFORM_ADMIN_EMAIL = OPERATOR;
  await t.mutation(api.platform.bootstrap, {
    email: OPERATOR,
    displayName: "Jonathen",
    bootstrapCode: "test-bootstrap-code-0123456789",
  });
  const operator = t.withIdentity({
    subject: "op-1",
    email: OPERATOR,
    name: "Jonathen",
    sessionId: "sess-op-1",
  });
  await operator.mutation(api.platform.linkSession, {});
  const started = await operator.mutation(api.platform.beginTotpEnrollment, {});
  await operator.mutation(api.platform.confirmTotp, {
    code: await totpCode(started.secret, Date.now()),
  });
  return operator;
}

async function companyAdmin(t: ReturnType<typeof convexTest>) {
  await t.mutation(api.authz.ensureSystemRoles, {});
  await t.mutation(internal.tenants.provision, {
    name: "Northwind",
    slug: "northwind",
    entraDirectoryId: TENANT,
    clientId: CLIENT,
    clientSecret: "northwind-client-secret",
    primaryContactName: "Ada Admin",
    primaryContactEmail: "ada@northwind.example",
  });
  await t.mutation(internal.authz.applyDirectorySync, {
    betterAuthUserId: "ba-admin",
    entraObjectId: ADMIN_OID,
    entraTenantId: TENANT,
    displayName: "Ada Admin",
    email: "ada@northwind.example",
    groupIds: [],
    source: "graph",
  });
  return t.withIdentity({ subject: "ba-admin", email: "ada@northwind.example" });
}

describe("suiteApps", () => {
  test("defaults existing companies to assets only and lets operators enable pdf", async () => {
    const t = convexTest(schema, modules);
    const operator = await readyOperator(t);
    const admin = await companyAdmin(t);

    expect(await admin.query(api.suiteApps.mine, {})).toEqual({
      apps: ["assets"],
      companySlug: "northwind",
    });

    expect(await operator.query(api.suiteApps.companyApps, { slug: "northwind" })).toEqual({
      slug: "northwind",
      apps: ["assets"],
    });

    await expect(
      admin.mutation(api.suiteApps.setCompanyApps, {
        slug: "northwind",
        apps: ["assets", "pdf"],
      }),
    ).rejects.toThrow();

    await expect(
      operator.mutation(api.suiteApps.setCompanyApps, {
        slug: "northwind",
        apps: [],
      }),
    ).rejects.toThrow(/at least one/i);

    const updated = await operator.mutation(api.suiteApps.setCompanyApps, {
      slug: "northwind",
      apps: ["pdf", "assets"],
    });
    expect(updated).toEqual({
      slug: "northwind",
      apps: ["assets", "pdf"],
    });

    expect(await admin.query(api.suiteApps.mine, {})).toEqual({
      apps: ["assets", "pdf"],
      companySlug: "northwind",
    });
  });
});
