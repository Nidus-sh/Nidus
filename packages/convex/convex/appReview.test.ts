/// <reference types="vite/client" />
import { COMPANY_FEATURES } from "@itam/shared";
import { convexTest } from "convex-test";
import { afterEach, describe, expect, test, vi } from "vitest";
import { api, internal } from "./_generated/api";
import { APP_REVIEW_EMAIL, APP_REVIEW_SLUG } from "./appReview";
import { verifyPassword } from "./lib/password";
import schema from "./schema";

const modules = import.meta.glob(["./**/*.ts", "!./**/*.test.ts", "!./auth.ts", "!./auth.config.ts", "!./convex.config.ts", "!./http.ts", "!./entra.ts"]);

afterEach(() => vi.unstubAllEnvs());

describe("App Review company", () => {
  test("needs the password env first", async () => {
    const t = convexTest(schema, modules);
    await expect(t.mutation(internal.appReview.provision, {})).rejects.toThrow(/DEMO_REVIEW_PASSWORD/);
  });

  test("makes a company on a Business trial whose reviewer is the Admin, with demo data", async () => {
    vi.stubEnv("DEMO_REVIEW_PASSWORD", "Review2026!!");
    const t = convexTest(schema, modules);
    await t.mutation(api.authz.ensureSystemRoles, {});
    const created = await t.mutation(internal.appReview.provision, {});
    expect(created.slug).toBe(APP_REVIEW_SLUG);
    const tenantId = await t.run(async (ctx) => (await ctx.db.query("tenants").withIndex("by_slug", (q) => q.eq("slug", APP_REVIEW_SLUG)).unique())!._id);
    expect(await t.mutation(internal.appReview.seed, { tenantId })).toMatchObject({ seeded: true });

    const state = await t.run(async (ctx) => {
      const company = (await ctx.db.query("tenants").withIndex("by_slug", (q) => q.eq("slug", APP_REVIEW_SLUG)).unique())!;
      const owner = (await ctx.db.get(company.ownerUserId!))!;
      const grants = await ctx.db.query("userRoleGrants").withIndex("by_user", (q) => q.eq("userId", owner._id)).collect();
      const roles = await Promise.all(grants.map((grant) => ctx.db.get(grant.roleId)));
      const cred = (await ctx.db.query("companyCredentials").withIndex("by_user", (q) => q.eq("userId", owner._id)).unique())!;
      const billing = await ctx.db.query("companyBilling").withIndex("by_tenant", (q) => q.eq("tenantId", company._id)).unique();
      const modules = await ctx.db.query("companyModules").withIndex("by_tenant", (q) => q.eq("tenantId", company._id)).unique();
      const assets = await ctx.db.query("assets").withIndex("by_company_and_archived", (q) => q.eq("tenantId", company._id)).collect();
      return { company, owner, roles: roles.map((role) => role?.key), cred, billing, modules, assets: assets.length };
    });
    expect(state.owner.email).toBe(APP_REVIEW_EMAIL);
    expect(state.roles).toEqual(["admin"]);
    expect(state.cred.mustChangePassword).toBeUndefined();
    expect(await verifyPassword(state.cred.passwordHash, "Review2026!!")).toBe(true);
    expect(state.billing).toMatchObject({ plan: "business", status: "trialing" });
    expect(state.billing!.trialEndsAt!).toBeGreaterThan(Date.now() + 300 * 24 * 60 * 60 * 1000);
    expect(state.modules?.enabled).toEqual([...COMPANY_FEATURES]);
    expect(state.assets).toBeGreaterThan(100);

    const options = await t.query(api.companyUsers.signInOptions, { slug: APP_REVIEW_SLUG });
    expect(options).toMatchObject({ found: true, passwordEnabled: true });
    await expect(t.mutation(internal.appReview.provision, {})).rejects.toThrow(/already exists/);
  });
});
