/// <reference types="vite/client" />
import { COMPANY_FEATURES, DEMO_COMPANY_SLUG, DEMO_EMAIL_DOMAIN, DEMO_REVIEW_EMAIL } from "@itam/shared";
import { convexTest } from "convex-test";
import { describe, expect, test, vi } from "vitest";
import { api, internal } from "./_generated/api";
import { DEMO_USER_EMAIL } from "./demo";
import { verifyPassword } from "./lib/password";
import { isDemoSession, requireSlug } from "./lib/company";
import { undeliverableAddress } from "./lib/email/send";
import schema from "./schema";

const modules = import.meta.glob(["./**/*.ts", "!./**/*.test.ts", "!./auth.ts", "!./auth.config.ts", "!./convex.config.ts", "!./http.ts", "!./entra.ts"]);

async function provisioned() {
  const t = convexTest(schema, modules);
  await t.mutation(api.authz.ensureSystemRoles, {});
  const { tenantId } = await t.mutation(internal.demo.provision, {});
  return { t, tenantId };
}

describe("public demo company", () => {
  test("provision makes one demo company whose shared user is a Manager", async () => {
    const { t, tenantId } = await provisioned();
    const state = await t.run(async (ctx) => {
      const company = await ctx.db.get(tenantId);
      const users = await ctx.db.query("users").withIndex("by_tenant", (q) => q.eq("tenantId", tenantId)).collect();
      const grants = await ctx.db.query("userRoleGrants").withIndex("by_user", (q) => q.eq("userId", users[0]!._id)).collect();
      const roles = await Promise.all(grants.map((grant) => ctx.db.get(grant.roleId)));
      const credentials = await ctx.db.query("companyCredentials").collect();
      const modules = await ctx.db.query("companyModules").withIndex("by_tenant", (q) => q.eq("tenantId", tenantId)).unique();
      return { company, users, roles: roles.map((role) => role?.key), credentials, modules };
    });
    expect(state.company).toMatchObject({ slug: DEMO_COMPANY_SLUG, name: "Acme Demo", status: "active", primaryColor: "#ffab01" });
    expect(state.users.map((user) => user.email)).toEqual([DEMO_USER_EMAIL]);
    expect(state.roles).toEqual(["manager"]);
    // No password: the only way in is the demo sign-in.
    expect(state.credentials).toHaveLength(0);
    expect(state.modules?.enabled).toEqual([...COMPANY_FEATURES]);
    await expect(t.mutation(internal.demo.provision, {})).rejects.toThrow(/already exists/);
  });

  test("with DEMO_REVIEW_PASSWORD set, an App Review Manager signs in with a password", async () => {
    vi.stubEnv("DEMO_REVIEW_PASSWORD", "review-pass-1234");
    try {
      const { t, tenantId } = await provisioned();
      const state = await t.run(async (ctx) => {
        const users = await ctx.db.query("users").withIndex("by_tenant", (q) => q.eq("tenantId", tenantId)).collect();
        const review = users.find((user) => user.email === DEMO_REVIEW_EMAIL)!;
        const grants = await ctx.db.query("userRoleGrants").withIndex("by_user", (q) => q.eq("userId", review._id)).collect();
        const roles = await Promise.all(grants.map((grant) => ctx.db.get(grant.roleId)));
        const credentials = await ctx.db.query("companyCredentials").collect();
        return { emails: users.map((user) => user.email).sort(), roles: roles.map((role) => role?.key), credentials };
      });
      expect(state.emails).toEqual([DEMO_REVIEW_EMAIL, DEMO_USER_EMAIL].sort());
      expect(state.roles).toEqual(["manager"]);
      expect(state.credentials).toHaveLength(1);
      expect(state.credentials[0]).toMatchObject({ tenantId, email: DEMO_REVIEW_EMAIL });
      expect(await verifyPassword(state.credentials[0]!.passwordHash, "review-pass-1234")).toBe(true);
      const options = await t.query(api.companyUsers.signInOptions, { slug: DEMO_COMPANY_SLUG });
      expect(options.passwordEnabled).toBe(true);
    } finally {
      vi.unstubAllEnvs();
    }
  });

  test("only the shared demo user gets the demo experience, not App Review", () => {
    const demo = { slug: DEMO_COMPANY_SLUG };
    expect(isDemoSession(demo, { email: DEMO_USER_EMAIL })).toBe(true);
    expect(isDemoSession(demo, { email: DEMO_REVIEW_EMAIL })).toBe(false);
    expect(isDemoSession(demo, { email: "Apple@Nidus.sh" })).toBe(false);
    expect(isDemoSession({ slug: "acme" }, { email: DEMO_USER_EMAIL })).toBe(false);
  });

  test("seed writes the acme catalog and directory at the demo email domain", async () => {
    const { t, tenantId } = await provisioned();
    const result = await t.mutation(internal.demo.seed, { tenantId });
    expect(result.seeded).toBe(true);
    const counts = await t.run(async (ctx) => {
      const assets = await ctx.db.query("assets").withIndex("by_company_and_archived", (q) => q.eq("tenantId", tenantId)).collect();
      const people = await ctx.db.query("directoryPeople").withIndex("by_tenant", (q) => q.eq("tenantId", tenantId)).collect();
      const users = await ctx.db.query("users").withIndex("by_tenant", (q) => q.eq("tenantId", tenantId)).collect();
      const notifications = await ctx.db.query("notifications").collect();
      return { assets: assets.length, people, users, notifications };
    });
    expect(counts.assets).toBe(287);
    expect(counts.people).toHaveLength(320);
    expect(counts.people.filter((person) => person.userId)).toHaveLength(64);
    expect(counts.people.every((person) => !person.mail || person.mail.endsWith(`@${DEMO_EMAIL_DOMAIN}`) || person.mail.endsWith("@partner.example"))).toBe(true);
    expect(counts.users.every((user) => user.email?.endsWith(`@${DEMO_EMAIL_DOMAIN}`))).toBe(true);
    const demoUser = counts.users.find((user) => user.email === DEMO_USER_EMAIL)!;
    expect(counts.notifications.length).toBeGreaterThan(0);
    expect(counts.notifications.every((note) => note.userId === demoUser._id)).toBe(true);
  });

  test("seed puts rows in every module, and its receipts verify", async () => {
    const { t, tenantId } = await provisioned();
    await t.mutation(internal.demo.seed, { tenantId });
    const tables = [
      "softwareLicenses", "licenseSeats", "contracts", "contractAssets", "maintenanceRecords", "assetDisposals",
      "loanerAssets", "loans", "lifecycleTemplates", "lifecycleChecklists", "lifecycleTasks", "staffReceipts",
      "projects", "projectTasks", "projectLinks", "mileageRates", "mileageTrips", "timeEntries", "vehicles",
      "costCenterBudgets", "reportSchedules", "countSessions", "countLines", "discrepancies",
    ] as const;
    const result = await t.run(async (ctx) => {
      const counts: Record<string, number> = {};
      for (const table of tables) {
        counts[table] = (await ctx.db.query(table).collect()).filter((row) => row.tenantId === tenantId).length;
      }
      const { verifyReceipt } = await import("./lib/receipts");
      const receipts = await ctx.db.query("staffReceipts").collect();
      const checks = await Promise.all(receipts.map((row) => verifyReceipt(row)));
      const trips = await ctx.db.query("mileageTrips").collect();
      return { counts, intact: checks.every((check) => check.intact), signed: receipts.filter((row) => row.status === "signed").length, tripStatuses: new Set(trips.map((trip) => trip.status)).size };
    });
    for (const table of tables) expect(result.counts[table], table).toBeGreaterThan(0);
    expect(result.intact).toBe(true);
    expect(result.signed).toBeGreaterThan(0);
    // Drafts, submitted, approved, rejected and paid, so Approvals has work.
    expect(result.tripStatuses).toBe(5);
  });

  test("sign-in material is rate limited per address", async () => {
    const { t } = await provisioned();
    const first = await t.mutation(internal.demo.signInMaterial, { clientIp: "203.0.113.9" });
    expect(first.status).toBe("ok");
    for (let i = 1; i < 30; i += 1) await t.mutation(internal.demo.signInMaterial, { clientIp: "203.0.113.9" });
    expect((await t.mutation(internal.demo.signInMaterial, { clientIp: "203.0.113.9" })).status).toBe("limited");
    expect((await t.mutation(internal.demo.signInMaterial, { clientIp: "203.0.113.10" })).status).toBe("ok");
  });

  test("sign-in material is unavailable without a demo company", async () => {
    const t = convexTest(schema, modules);
    expect((await t.mutation(internal.demo.signInMaterial, {})).status).toBe("unavailable");
    expect(await t.mutation(internal.demo.reset, {})).toEqual({ reset: false });
  });

  test("reset releases the old company and makes a fresh one", async () => {
    const { t, tenantId } = await provisioned();
    const result = await t.mutation(internal.demo.reset, {});
    expect(result.reset).toBe(true);
    const state = await t.run(async (ctx) => ({
      old: await ctx.db.get(tenantId),
      current: await ctx.db.query("tenants").withIndex("by_slug", (q) => q.eq("slug", DEMO_COMPANY_SLUG)).unique(),
    }));
    expect(state.old?.status).toBe("archived");
    expect(state.old?.slug).not.toBe(DEMO_COMPANY_SLUG);
    expect(state.old?.deletionStartedAt).toBeTypeOf("number");
    expect(state.current?._id).not.toBe(tenantId);
    expect(state.current?.status).toBe("active");
  });

  test("customers cannot take the demo subdomain, and its mail is never sent", () => {
    expect(() => requireSlug(DEMO_COMPANY_SLUG)).toThrow(/reserved/);
    expect(undeliverableAddress(`ana@${DEMO_EMAIL_DOMAIN}`)).toBe(true);
    expect(undeliverableAddress("ana@contoso.example")).toBe(false);
  });
});
