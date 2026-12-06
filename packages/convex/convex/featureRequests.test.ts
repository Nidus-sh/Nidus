/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { describe, expect, test } from "vitest";
import { api } from "./_generated/api";
import { featureSimilarity, MERGE_THRESHOLD, SUGGEST_THRESHOLD } from "./lib/featureSimilarity";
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

describe("feature similarity", () => {
  test("rewordings of the same idea match; different ideas do not", () => {
    const same = featureSimilarity({ title: "Export assets to CSV" }, { title: "CSV export of the asset list" });
    expect(same).toBeGreaterThanOrEqual(MERGE_THRESHOLD);
    const synonyms = featureSimilarity({ title: "Download equipment list as Excel" }, { title: "Export asset list to CSV" });
    expect(synonyms).toBeGreaterThanOrEqual(MERGE_THRESHOLD);
    const different = featureSimilarity({ title: "Export assets to CSV" }, { title: "Dark mode for the mobile scanner" });
    expect(different).toBeLessThan(SUGGEST_THRESHOLD);
    const related = featureSimilarity(
      { title: "Alerts when a warranty expires" },
      { title: "Warranty expiry report" },
    );
    expect(related).toBeGreaterThanOrEqual(SUGGEST_THRESHOLD);
  });
});

describe("feature requests", () => {
  test("a similar request from another company becomes an upvote, not a duplicate", async () => {
    await withEnv(async () => {
      const { t, contoso, fabrikam } = await setup();
      const first = await contoso.mutation(api.featureRequests.submit, {
        title: "Export assets to CSV",
        description: "Our finance team needs the asset list in Excel every month.",
      });
      expect(first.outcome).toBe("created");

      const suggestions = await fabrikam.query(api.featureRequests.findSimilar, { title: "CSV export of the asset list" });
      expect(suggestions[0]).toMatchObject({ id: first.requestId, willMerge: true, votedByUs: false, voteCount: 1 });

      const second = await fabrikam.mutation(api.featureRequests.submit, {
        title: "CSV export of the asset list",
        description: "Fabrikam-specific detail.",
      });
      expect(second).toMatchObject({ outcome: "upvoted", requestId: first.requestId, title: "Export assets to CSV" });

      const rows = await t.run(async (ctx) => await ctx.db.query("featureRequests").collect());
      expect(rows).toHaveLength(1);
      expect(rows[0]!.voteCount).toBe(2);

      // Same company again: no double vote.
      const again = await fabrikam.mutation(api.featureRequests.submit, { title: "Export the assets as CSV" });
      expect(again.outcome).toBe("already_voted");

      // Each company sees only its own wording.
      const contosoView = await contoso.query(api.featureRequests.listForCompany, {});
      const fabrikamView = await fabrikam.query(api.featureRequests.listForCompany, {});
      expect(contosoView.ours[0]).toMatchObject({ voteCount: 2, createdByUs: true });
      expect(JSON.stringify(contosoView)).not.toContain("Fabrikam-specific");
      expect(fabrikamView.ours[0]!.ourNote).toContain("Fabrikam-specific");
      expect(JSON.stringify(fabrikamView)).not.toContain("finance team");
    });
  });

  test("a different idea creates its own request and shows up as popular for others", async () => {
    await withEnv(async () => {
      const { contoso, fabrikam } = await setup();
      await contoso.mutation(api.featureRequests.submit, { title: "Export assets to CSV" });
      const other = await fabrikam.mutation(api.featureRequests.submit, { title: "Dark mode for the mobile scanner" });
      expect(other.outcome).toBe("created");
      const view = await contoso.query(api.featureRequests.listForCompany, {});
      expect(view.popular.map((row) => row.title)).toContain("Dark mode for the mobile scanner");
      expect(view.popular[0]!.ourNote).toBeNull();

      await contoso.mutation(api.featureRequests.upvote, { requestId: other.requestId });
      const after = await contoso.query(api.featureRequests.listForCompany, {});
      expect(after.ours.find((row) => row.id === other.requestId)).toMatchObject({ voteCount: 2, votedByUs: true });

      await contoso.mutation(api.featureRequests.removeVote, { requestId: other.requestId });
      const removed = await contoso.query(api.featureRequests.listForCompany, {});
      expect(removed.ours.some((row) => row.id === other.requestId)).toBe(false);
    });
  });

  test("operators see every company's wording, set status, and merge duplicates", async () => {
    await withEnv(async () => {
      const { operator, contoso, fabrikam } = await setup();
      const a = await contoso.mutation(api.featureRequests.submit, { title: "Warranty expiry alerts", description: "Contoso wording" });
      const b = await fabrikam.mutation(api.featureRequests.submit, { title: "Report of devices out of support", description: "Fabrikam wording" });
      expect(b.outcome).toBe("created");

      const listed = await operator.query(api.featureRequests.listForOperator, {});
      expect(listed).toHaveLength(2);

      const merged = await operator.mutation(api.featureRequests.merge, { sourceId: b.requestId, targetId: a.requestId });
      expect(merged.moved).toBe(1);
      await operator.mutation(api.featureRequests.setStatus, { requestId: a.requestId, status: "planned", note: "Planned for March" });

      const after = await operator.query(api.featureRequests.listForOperator, {});
      const target = after.find((row) => row.id === a.requestId)!;
      expect(target).toMatchObject({ status: "planned", voteCount: 2, operatorNote: "Planned for March" });
      expect(target.votes.map((vote) => vote.companySlug).sort()).toEqual(["contoso", "fabrikam"]);
      expect(target.votes.find((vote) => vote.companySlug === "fabrikam")!.note).toContain("Fabrikam wording");
      expect(after.find((row) => row.id === b.requestId)).toMatchObject({ status: "merged", mergedIntoId: a.requestId });

      const fabrikamView = await fabrikam.query(api.featureRequests.listForCompany, {});
      expect(fabrikamView.ours[0]).toMatchObject({ id: a.requestId, status: "planned", operatorNote: "Planned for March" });
    });
  });

  test("companies cannot reach operator functions", async () => {
    await withEnv(async () => {
      const { contoso } = await setup();
      await expect(contoso.query(api.featureRequests.listForOperator, {})).rejects.toThrow();
    });
  });
});
