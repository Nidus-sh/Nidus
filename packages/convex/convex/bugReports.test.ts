/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { describe, expect, test } from "vitest";
import { api } from "./_generated/api";
import { totpCode } from "./lib/totp";
import schema from "./schema";

const modules = import.meta.glob(["./**/*.ts", "!./**/*.test.ts", "!./auth.ts", "!./auth.config.ts", "!./convex.config.ts", "!./http.ts", "!./entra.ts"]);

const OPERATOR = "ops@nidus.example";
const ENV_KEYS = ["ITAM_LOCAL_DEV_BYPASS", "ITAM_PLATFORM_ADMIN_EMAIL", "ITAM_SIGNUP_ENABLED", "SITE_URL", "ITAM_EMAIL_API_KEY", "ITAM_EMAIL_FROM"] as const;

async function withEnv(run: () => Promise<void>) {
  const saved = new Map<string, string | undefined>();
  for (const key of ENV_KEYS) saved.set(key, process.env[key]);
  try {
    delete process.env.ITAM_LOCAL_DEV_BYPASS;
    delete process.env.ITAM_EMAIL_API_KEY;
    delete process.env.ITAM_EMAIL_FROM;
    process.env.ITAM_PLATFORM_ADMIN_EMAIL = OPERATOR;
    process.env.ITAM_SIGNUP_ENABLED = "true";
    process.env.SITE_URL = "http://127.0.0.1:43123";
    await run();
  } finally {
    for (const [key, value] of saved) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
}

/** Two companies with a signed-in owner (admin) each, plus a ready operator. */
async function setup() {
  const t = convexTest(schema, modules);
  await t.mutation(api.authz.ensureSystemRoles, {});
  await t.mutation(api.platform.bootstrap, { email: OPERATOR, displayName: "Jonathen", bootstrapCode: "test-bootstrap-code-0123456789" });
  const operator = t.withIdentity({ subject: "op-1", email: OPERATOR, name: "Jonathen", sessionId: "sess-op-1" });
  await operator.mutation(api.platform.linkSession, {});
  const started = await operator.mutation(api.platform.beginTotpEnrollment, {});
  await operator.mutation(api.platform.confirmTotp, { code: await totpCode(started.secret, Date.now()) });

  const admins = [];
  for (const [slug, name, email] of [
    ["contoso", "Contoso", "ada@contoso.example"],
    ["fabrikam", "Fabrikam", "bo@fabrikam.example"],
  ] as const) {
    await operator.action(api.platformConsole.provisionTenant, { name, slug, ownerName: `${name} Owner`, ownerEmail: email });
    await t.run(async (ctx) => {
      const company = await ctx.db.query("tenants").withIndex("by_slug", (q) => q.eq("slug", slug)).unique();
      const user = (await ctx.db.query("users").withIndex("by_tenant", (q) => q.eq("tenantId", company!._id)).collect())[0]!;
      await ctx.db.patch(user._id, { betterAuthUserId: `ba-${slug}` });
      const cred = await ctx.db.query("companyCredentials").withIndex("by_user", (q) => q.eq("userId", user._id)).unique();
      if (cred) await ctx.db.patch(cred._id, { mustChangePassword: undefined });
    });
    admins.push(t.withIdentity({ subject: `ba-${slug}`, email }));
  }
  return { t, operator, contoso: admins[0]!, fabrikam: admins[1]! };
}


/** A company member with no role at all: anyone signed in can report a bug. */
async function addMember(t: Awaited<ReturnType<typeof setup>>["t"], slug: string) {
  const userId = await t.run(async (ctx) => {
    const company = await ctx.db.query("tenants").withIndex("by_slug", (q) => q.eq("slug", slug)).unique();
    const now = Date.now();
    return await ctx.db.insert("users", {
      tenantId: company!._id,
      betterAuthUserId: `ba-member-${slug}`,
      email: `member@${slug}.example`,
      displayName: "Mo Member",
      lifecycle: "active",
      accountEnabled: true,
      isArchived: false,
      createdAt: now,
      updatedAt: now,
    });
  });
  return { userId, member: t.withIdentity({ subject: `ba-member-${slug}`, email: `member@${slug}.example` }) };
}

describe("bug reports", () => {
  test("a member reports a bug with recent error codes; admins see the company's, operators triage", async () => {
    await withEnv(async () => {
      const { t, operator, contoso, fabrikam } = await setup();
      const { userId, member } = await addMember(t, "contoso");
      await t.run(async (ctx) => {
        const user = await ctx.db.get(userId);
        const now = Date.now();
        await ctx.db.insert("clientErrors", {
          code: "NX-6C3B0F2A",
          tenantId: user!.tenantId,
          userId,
          shown: "Asset could not be saved.",
          path: "/assets/new",
          count: 1,
          createdAt: now,
          lastSeenAt: now,
        });
      });

      const context = await member.query(api.bugReports.formContext, {});
      expect(context.recentErrors.map((row) => row.code)).toEqual(["NX-6C3B0F2A"]);

      const { reportId } = await member.mutation(api.bugReports.submit, {
        title: "Saving an asset fails",
        details: "I filled in the form and pressed Save. It showed an error.",
        expected: "The asset is created.",
        errorCodes: ["nx-11223344", "garbage"],
        path: "/assets/new",
        userAgent: "Mozilla/5.0 test",
      });

      const mine = await member.query(api.bugReports.listForCompany, {});
      expect(mine.companyWide).toBe(false);
      expect(mine.reports).toHaveLength(1);
      expect(mine.reports[0]!.errorCodes).toEqual(["NX-11223344", "NX-6C3B0F2A"]);
      expect(mine.reports[0]!.status).toBe("new");

      const admin = await contoso.query(api.bugReports.listForCompany, {});
      expect(admin.companyWide).toBe(true);
      expect(admin.reports.map((row) => row.id)).toEqual([reportId]);
      expect(admin.reports[0]!.mine).toBe(false);

      const other = await fabrikam.query(api.bugReports.listForCompany, {});
      expect(other.reports).toEqual([]);

      const triage = await operator.query(api.bugReports.listForOperator, {});
      expect(triage).toHaveLength(1);
      expect(triage[0]!.companySlug).toBe("contoso");
      expect(triage[0]!.reporterEmail).toBe("member@contoso.example");

      await operator.mutation(api.bugReports.setStatus, { reportId, status: "fixed", note: "Fixed in today's release." });
      const after = await member.query(api.bugReports.listForCompany, {});
      expect(after.reports[0]!.status).toBe("fixed");
      expect(after.reports[0]!.operatorNote).toBe("Fixed in today's release.");

      await expect(member.mutation(api.bugReports.setStatus, { reportId, status: "closed" })).rejects.toThrow();
      await expect(contoso.query(api.bugReports.listForOperator, {})).rejects.toThrow();
    });
  });

  test("validates the text and limits reports per person per day", async () => {
    await withEnv(async () => {
      const { t } = await setup();
      const { member } = await addMember(t, "contoso");
      await expect(member.mutation(api.bugReports.submit, { title: "x", details: "Something broke on the page." })).rejects.toThrow(
        /Summary/,
      );
      await expect(member.mutation(api.bugReports.submit, { title: "Broken page", details: "bad" })).rejects.toThrow(/what happened/);
      for (let index = 0; index < 10; index += 1) {
        await member.mutation(api.bugReports.submit, { title: `Broken page ${index}`, details: "The page shows nothing at all." });
      }
      await expect(
        member.mutation(api.bugReports.submit, { title: "Broken page 11", details: "The page shows nothing at all." }),
      ).rejects.toThrow(/a lot of reports/);
    });
  });

  test("a signed-out caller cannot report", async () => {
    await withEnv(async () => {
      const { t } = await setup();
      await expect(t.mutation(api.bugReports.submit, { title: "Broken page", details: "The page shows nothing at all." })).rejects.toThrow();
    });
  });
});
