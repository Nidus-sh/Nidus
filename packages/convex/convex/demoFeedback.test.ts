/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { afterEach, beforeEach, describe, expect, test } from "vitest";
import { api, internal } from "./_generated/api";
import { totpCode } from "./lib/totp";
import schema from "./schema";

const modules = import.meta.glob(["./**/*.ts", "!./**/*.test.ts", "!./auth.ts", "!./auth.config.ts", "!./convex.config.ts", "!./http.ts", "!./entra.ts"]);

const OPERATOR = "ops@nidus.example";
let savedAdmin: string | undefined;

beforeEach(() => {
  savedAdmin = process.env.ITAM_PLATFORM_ADMIN_EMAIL;
  process.env.ITAM_PLATFORM_ADMIN_EMAIL = OPERATOR;
});
afterEach(() => {
  if (savedAdmin === undefined) delete process.env.ITAM_PLATFORM_ADMIN_EMAIL;
  else process.env.ITAM_PLATFORM_ADMIN_EMAIL = savedAdmin;
});

async function setup() {
  const t = convexTest(schema, modules);
  await t.mutation(api.authz.ensureSystemRoles, {});
  const { tenantId } = await t.mutation(internal.demo.provision, {});
  await t.run(async (ctx) => {
    const user = (await ctx.db.query("users").withIndex("by_tenant", (q) => q.eq("tenantId", tenantId)).collect())[0]!;
    await ctx.db.patch(user._id, { betterAuthUserId: "ba-demo" });
  });
  const visitor = t.withIdentity({ subject: "ba-demo" });

  await t.mutation(api.platform.bootstrap, { email: OPERATOR, displayName: "Jonathen", bootstrapCode: "test-bootstrap-code-0123456789" });
  const operator = t.withIdentity({ subject: "op-1", email: OPERATOR, name: "Jonathen", sessionId: "sess-op-1" });
  await operator.mutation(api.platform.linkSession, {});
  const started = await operator.mutation(api.platform.beginTotpEnrollment, {});
  await operator.mutation(api.platform.confirmTotp, { code: await totpCode(started.secret, Date.now()) });
  return { t, tenantId, visitor, operator };
}

describe("demo exit feedback", () => {
  test("a demo visitor's feedback is saved, outlives the demo reset, and only operators read it", async () => {
    const { t, visitor, operator } = await setup();
    await visitor.mutation(api.demoFeedback.submit, {
      email: " Ada@Contoso.Example ",
      thoughts: "Scanning was quick.",
      wish: "",
      path: "/assets",
    });
    await expect(visitor.query(api.demoFeedback.listForOperator, {})).rejects.toThrow();

    await t.mutation(internal.demo.reset, {});
    const list = await operator.query(api.demoFeedback.listForOperator, {});
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ email: "ada@contoso.example", thoughts: "Scanning was quick.", wish: "", path: "/assets" });
  });

  test("needs a valid email and at least one answer, and is rate limited per email", async () => {
    const { visitor } = await setup();
    await expect(visitor.mutation(api.demoFeedback.submit, { email: "", thoughts: "Nice", wish: "" })).rejects.toThrow(/email/i);
    await expect(visitor.mutation(api.demoFeedback.submit, { email: "nope", thoughts: "Nice", wish: "" })).rejects.toThrow(/valid email/);
    await expect(visitor.mutation(api.demoFeedback.submit, { email: "a@b.example", thoughts: " ", wish: "" })).rejects.toThrow(/what you thought/);
    for (let i = 0; i < 3; i++) {
      await visitor.mutation(api.demoFeedback.submit, { email: "a@b.example", thoughts: "", wish: `Feature ${i}` });
    }
    await expect(visitor.mutation(api.demoFeedback.submit, { email: "a@b.example", thoughts: "", wish: "More" })).rejects.toThrow(/already have/);
  });

  test("people in a real company cannot send demo feedback", async () => {
    const { t, operator } = await setup();
    await operator.action(api.platformConsole.provisionTenant, { name: "Contoso", slug: "contoso", ownerName: "Ada", ownerEmail: "ada@contoso.example" });
    await t.run(async (ctx) => {
      const company = await ctx.db.query("tenants").withIndex("by_slug", (q) => q.eq("slug", "contoso")).unique();
      const user = (await ctx.db.query("users").withIndex("by_tenant", (q) => q.eq("tenantId", company!._id)).collect())[0]!;
      await ctx.db.patch(user._id, { betterAuthUserId: "ba-contoso" });
      const cred = await ctx.db.query("companyCredentials").withIndex("by_user", (q) => q.eq("userId", user._id)).unique();
      if (cred) await ctx.db.patch(cred._id, { mustChangePassword: undefined });
    });
    const admin = t.withIdentity({ subject: "ba-contoso", email: "ada@contoso.example" });
    await expect(admin.mutation(api.demoFeedback.submit, { email: "ada@contoso.example", thoughts: "Hi", wish: "" })).rejects.toThrow(/demo only/);
  });
});
