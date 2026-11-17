/// <reference types="vite/client" />
import betterAuthTest from "@convex-dev/better-auth/test";
import { convexTest } from "convex-test";
import { afterEach, describe, expect, test as baseTest, vi } from "vitest";

// Setup hashes several PBKDF2 passwords; give each test room.
const test = (name: string, fn: () => Promise<void> | void) => baseTest(name, fn, 30_000);
import { api, internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { companyEmailBrand } from "./lib/email/brand";
import { sendEmail } from "./lib/email/send";
import { escapeHtml, inviteEmail, NIDUS_BRAND, NIDUS_EMAIL_LOGO_URL, passwordResetEmail } from "./lib/email/templates";
import { hashPassword, verifyPassword } from "./lib/password";
import { totpCode } from "./lib/totp";
import schema from "./schema";

const modules = import.meta.glob(["./**/*.ts", "!./**/*.test.ts", "!./auth.ts", "!./auth.config.ts", "!./convex.config.ts", "!./http.ts", "!./entra.ts"]);

const OPERATOR = "ops@nidus.example";
const OWNER_EMAIL = "ada@contoso.example";
const ENV_KEYS = [
  "ITAM_LOCAL_DEV_BYPASS", "ITAM_PLATFORM_ADMIN_EMAIL", "ITAM_SIGNUP_ENABLED", "SITE_URL", "ITAM_EMAIL_API_KEY",
  "ITAM_EMAIL_FROM", "ITAM_APEX_DOMAIN", "ITAM_NOTIFY_DRY_RUN", "ITAM_EMAIL_FORCE_SEND",
] as const;

type Sent = { to: string[]; subject: string; html: string; text: string; headers: Record<string, string> };

function stubResend() {
  const sent: Sent[] = [];
  const fetchMock = vi.fn(async (_url: string, init: RequestInit) => {
    const body = JSON.parse(String(init.body)) as Omit<Sent, "headers">;
    sent.push({ ...body, headers: init.headers as Record<string, string> });
    return new Response(JSON.stringify({ id: `re_${sent.length}` }), { status: 200 });
  });
  vi.stubGlobal("fetch", fetchMock);
  return { sent, fetchMock };
}

function tokenFrom(message: Sent | undefined) {
  const match = /token=([A-Za-z0-9_-]+)/.exec(message?.text ?? "");
  if (!match) throw new Error("no link in email");
  return match[1]!;
}

async function withEnv(run: () => Promise<void>) {
  const saved = new Map<string, string | undefined>();
  for (const key of ENV_KEYS) saved.set(key, process.env[key]);
  try {
    delete process.env.ITAM_LOCAL_DEV_BYPASS;
    delete process.env.ITAM_NOTIFY_DRY_RUN;
    delete process.env.ITAM_EMAIL_API_KEY;
    delete process.env.ITAM_EMAIL_FROM;
    process.env.ITAM_PLATFORM_ADMIN_EMAIL = OPERATOR;
    process.env.ITAM_SIGNUP_ENABLED = "true";
    process.env.SITE_URL = "http://127.0.0.1:43123";
    process.env.ITAM_APEX_DOMAIN = "nidus.localhost";
    await run();
  } finally {
    for (const [key, value] of saved) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
}

function enableEmail() {
  process.env.ITAM_EMAIL_API_KEY = "re_test_key";
  process.env.ITAM_EMAIL_FROM = "Nidus <no-reply@mail.nidus.sh>";
}

/** Operator + a provisioned Contoso whose owner already chose a password. */
async function setup() {
  const t = convexTest(schema, modules);
  betterAuthTest.register(t);
  await t.mutation(api.authz.ensureSystemRoles, {});
  await t.mutation(api.platform.bootstrap, { email: OPERATOR, displayName: "Jonathen", bootstrapCode: "test-bootstrap-code-0123456789" });
  const operator = t.withIdentity({ subject: "op-1", email: OPERATOR, name: "Jonathen", sessionId: "sess-op-1" });
  await operator.mutation(api.platform.linkSession, {});
  const started = await operator.mutation(api.platform.beginTotpEnrollment, {});
  await operator.mutation(api.platform.confirmTotp, { code: await totpCode(started.secret, Date.now()) });
  await operator.action(api.platformConsole.provisionTenant, { name: "Contoso", slug: "contoso", ownerName: "Ada Owner", ownerEmail: OWNER_EMAIL });
  const ids = await t.run(async (ctx) => {
    const company = await ctx.db.query("tenants").withIndex("by_slug", (q) => q.eq("slug", "contoso")).unique();
    const user = (await ctx.db.query("users").withIndex("by_tenant", (q) => q.eq("tenantId", company!._id)).collect())[0]!;
    const cred = await ctx.db.query("companyCredentials").withIndex("by_user", (q) => q.eq("userId", user._id)).unique();
    await ctx.db.patch(cred!._id, { mustChangePassword: undefined });
    return { companyId: company!._id, userId: user._id, credId: cred!._id };
  });
  await t.mutation(internal.companyUsers.bindBetterAuthUser, { userId: ids.userId, betterAuthUserId: "ba-owner" });
  const owner = t.withIdentity({ subject: "ba-owner", email: OWNER_EMAIL });
  const cred = async () => (await t.run(async (ctx) => await ctx.db.get(ids.credId)))!;
  return { t, operator, owner, ids, cred };
}

async function tokenRows(t: Awaited<ReturnType<typeof setup>>["t"]) {
  return await t.run(async (ctx) => await ctx.db.query("emailTokens").collect());
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("email templates", () => {
  test("escape every dynamic value and carry a plain-text twin", () => {
    const evil = { ...NIDUS_BRAND, name: `<script>alert(1)</script>` };
    const rendered = inviteEmail(evil, { link: "https://x.nidus.sh/accept-invite?token=a&b", ttlMs: 86_400_000, audience: "company", invitedBy: `"Mallory"`, signInUrl: null });
    expect(rendered.html).not.toContain("<script>");
    expect(rendered.html).toContain(escapeHtml("<script>alert(1)</script>"));
    expect(rendered.html).toContain("token=a&amp;b");
    expect(rendered.text).toContain("https://x.nidus.sh/accept-invite?token=a&b");
    const reset = passwordResetEmail(NIDUS_BRAND, { link: "https://n/x", ttlMs: 30 * 60_000, audience: "operator" });
    expect(reset.subject).toContain("operator");
    expect(reset.text).toContain("30 minutes");
  });
});

describe("company password reset", () => {
  test("is only sent to a confirmed address, then resets once and confirms the email", async () => {
    await withEnv(async () => {
      const { t, owner, ids, cred } = await setup();
      enableEmail();
      const { sent } = stubResend();

      // Unknown and unconfirmed addresses: same answer, nothing issued.
      await t.mutation(internal.passwordReset.requestCompanyReset, { slug: "contoso", email: "nobody@contoso.example" });
      await t.mutation(internal.passwordReset.requestCompanyReset, { slug: "contoso", email: OWNER_EMAIL });
      expect(await tokenRows(t)).toHaveLength(0);

      // Confirm the address from the profile.
      await owner.mutation(api.emails.requestEmailVerification, {});
      const verifyRow = (await tokenRows(t))[0]!;
      await t.action(internal.emails.deliverToken, { tokenId: verifyRow._id });
      expect(sent[0]!.to).toEqual([OWNER_EMAIL]);
      expect(sent[0]!.headers["idempotency-key"]).toBe(`token:${verifyRow._id}`);
      const verifyToken = tokenFrom(sent[0]);
      expect(sent[0]!.text).toContain("http://contoso.nidus.localhost:43123/verify-email?token=");
      await expect(t.mutation(api.emails.verifyEmail, { token: verifyToken })).resolves.toEqual({ ok: true, companySlug: "contoso" });
      await expect(t.mutation(api.emails.verifyEmail, { token: verifyToken })).resolves.toMatchObject({ ok: false });
      expect((await cred()).emailVerifiedAt).toBeTypeOf("number");

      // Now a reset link is issued and works exactly once.
      await t.mutation(internal.passwordReset.requestCompanyReset, { slug: "contoso", email: OWNER_EMAIL.toUpperCase() });
      const resetRow = (await tokenRows(t)).find((row) => row.purpose === "company_password_reset")!;
      await t.action(internal.emails.deliverToken, { tokenId: resetRow._id });
      const token = tokenFrom(sent[1]);
      expect(sent[1]!.text).toContain("/reset-password?token=");
      // Not stored in plaintext.
      expect(JSON.stringify(await tokenRows(t))).not.toContain(token);

      await expect(t.query(internal.passwordReset.companyTokenMaterial, { token, slug: "fabrikam" })).resolves.toEqual({ ok: false, email: null });
      await expect(t.query(internal.passwordReset.companyTokenMaterial, { token, slug: "contoso" })).resolves.toEqual({ ok: true, email: OWNER_EMAIL });
      const newPasswordHash = await hashPassword("a brand new passphrase");
      await expect(t.mutation(internal.passwordReset.commitCompanyToken, { token, slug: "contoso", newPasswordHash })).resolves.toEqual({
        ok: true,
        purpose: "company_password_reset",
      });
      expect(await verifyPassword((await cred()).passwordHash, "a brand new passphrase")).toBe(true);
      await expect(t.mutation(internal.passwordReset.commitCompanyToken, { token, slug: "contoso", newPasswordHash })).resolves.toMatchObject({ ok: false });

      const audits = await t.run(async (ctx) => (await ctx.db.query("auditEvents").collect()).map((row) => row.action));
      expect(audits).toEqual(expect.arrayContaining(["auth.password_reset_unverified", "auth.email_verified", "auth.password_reset_completed"]));
      void ids;
    });
  });

  test("an expired link is refused", async () => {
    await withEnv(async () => {
      const { t, cred } = await setup();
      enableEmail();
      const { sent } = stubResend();
      const credId = (await cred())._id;
      await t.run(async (ctx) => ctx.db.patch(credId, { emailVerifiedAt: Date.now() }));
      await t.mutation(internal.passwordReset.requestCompanyReset, { slug: "contoso", email: OWNER_EMAIL });
      const row = (await tokenRows(t))[0]!;
      await t.action(internal.emails.deliverToken, { tokenId: row._id });
      await t.run(async (ctx) => ctx.db.patch(row._id, { expiresAt: Date.now() - 1 }));
      await expect(t.query(internal.passwordReset.companyTokenMaterial, { token: tokenFrom(sent[0]), slug: "contoso" })).resolves.toMatchObject({ ok: false });
    });
  });

  test("requests are throttled per address", async () => {
    await withEnv(async () => {
      const { t, cred } = await setup();
      enableEmail();
      stubResend();
      const credId = (await cred())._id;
      await t.run(async (ctx) => ctx.db.patch(credId, { emailVerifiedAt: Date.now() }));
      for (let i = 0; i < 8; i += 1) {
        await t.mutation(internal.passwordReset.requestCompanyReset, { slug: "contoso", email: OWNER_EMAIL });
      }
      const rows = await tokenRows(t);
      expect(rows.length).toBeLessThanOrEqual(5);
      // Older links are revoked when a new one is issued.
      expect(rows.filter((row) => !row.revokedAt)).toHaveLength(1);
    });
  });
});

describe("company invites", () => {
  test("admin invite without a password needs email, then the link sets the password and confirms the address", async () => {
    await withEnv(async () => {
      const { t, owner } = await setup();
      await expect(
        owner.mutation(api.companyUsers.createUser, { displayName: "Bea Tech", email: "bea@contoso.example", roleKey: "manager" }),
      ).rejects.toThrow(/email is not set up/i);
      enableEmail();
      const { sent } = stubResend();
      const created = await owner.mutation(api.companyUsers.createUser, { displayName: "Bea Tech", email: "Bea@Contoso.example", roleKey: "manager" });
      expect(created).toMatchObject({ email: "bea@contoso.example", invited: true });
      const row = (await tokenRows(t)).find((r) => r.purpose === "company_invite")!;
      expect(row.invitedBy).toBe("Ada Owner");
      await t.action(internal.emails.deliverToken, { tokenId: row._id });
      expect(sent[0]!.subject).toContain("invited");
      const token = tokenFrom(sent[0]);
      expect(sent[0]!.text).toContain("/accept-invite?token=");
      // An invited account cannot ask for a reset before accepting.
      await t.mutation(internal.passwordReset.requestCompanyReset, { slug: "contoso", email: "bea@contoso.example" });
      expect((await tokenRows(t)).filter((r) => r.purpose === "company_password_reset")).toHaveLength(0);
      await expect(
        t.mutation(internal.passwordReset.commitCompanyToken, { token, slug: "contoso", newPasswordHash: await hashPassword("bea picks this one") }),
      ).resolves.toEqual({ ok: true, purpose: "company_invite" });
      const credential = await t.run(async (ctx) =>
        ctx.db.query("companyCredentials").withIndex("by_user", (q) => q.eq("userId", created.userId as Id<"users">)).unique(),
      );
      expect(credential?.invitePending).toBeUndefined();
      expect(credential?.emailVerifiedAt).toBeTypeOf("number");
    });
  });
});

describe("operator links", () => {
  test("emailed operator invite hides the setup code and the link binds the account once", async () => {
    await withEnv(async () => {
      const { t, operator } = await setup();
      enableEmail();
      const { sent } = stubResend();
      const invited = await operator.mutation(api.platformConsole.inviteOperator, { email: "grace@nidus.example", displayName: "Grace" });
      expect(invited).toEqual({ email: "grace@nidus.example", setupCode: null, emailed: true });
      const row = (await tokenRows(t)).find((r) => r.purpose === "operator_invite")!;
      await t.action(internal.emails.deliverToken, { tokenId: row._id });
      const token = tokenFrom(sent[0]);
      expect(sent[0]!.text).toContain("/platform/accept-invite?token=");
      await expect(t.query(internal.passwordReset.operatorTokenMaterial, { token })).resolves.toMatchObject({
        ok: true, purpose: "operator_invite", email: "grace@nidus.example", betterAuthUserId: null,
      });
      await expect(t.mutation(internal.passwordReset.commitOperatorToken, { token, betterAuthUserId: "ba-grace" })).resolves.toEqual({ ok: true });
      await expect(t.mutation(internal.passwordReset.commitOperatorToken, { token, betterAuthUserId: "ba-grace" })).resolves.toEqual({ ok: false });
      const grace = await t.run(async (ctx) => ctx.db.query("platformOperators").withIndex("by_email", (q) => q.eq("email", "grace@nidus.example")).unique());
      expect(grace).toMatchObject({ betterAuthUserId: "ba-grace" });
      expect(grace?.setupCodeHash).toBeUndefined();

      // Grace can now ask for a reset; a reset link must match her account.
      await t.mutation(internal.passwordReset.requestOperatorReset, { email: "grace@nidus.example" });
      const resetRow = (await tokenRows(t)).find((r) => r.purpose === "operator_password_reset")!;
      await t.action(internal.emails.deliverToken, { tokenId: resetRow._id });
      const resetToken = tokenFrom(sent[1]);
      await expect(t.mutation(internal.passwordReset.commitOperatorToken, { token: resetToken, betterAuthUserId: "someone-else" })).resolves.toEqual({ ok: false });
      await expect(t.mutation(internal.passwordReset.commitOperatorToken, { token: resetToken, betterAuthUserId: "ba-grace" })).resolves.toEqual({ ok: true });
    });
  });

  test("without email the invite still returns a one-time setup code", async () => {
    await withEnv(async () => {
      const { operator } = await setup();
      const invited = await operator.mutation(api.platformConsole.inviteOperator, { email: "lin@nidus.example", displayName: "Lin" });
      expect(invited.emailed).toBe(false);
      expect(invited.setupCode).toBeTypeOf("string");
    });
  });
});

describe("delivery", () => {
  test("dry run never calls the provider", async () => {
    await withEnv(async () => {
      const { t, owner } = await setup();
      enableEmail();
      const { fetchMock } = stubResend();
      process.env.ITAM_NOTIFY_DRY_RUN = "fixtures";
      await expect(owner.mutation(api.emails.requestEmailVerification, {})).rejects.toThrow(/not set up/i);
      delete process.env.ITAM_NOTIFY_DRY_RUN;
      await owner.mutation(api.emails.requestEmailVerification, {});
      process.env.ITAM_NOTIFY_DRY_RUN = "fixtures";
      const row = (await tokenRows(t))[0]!;
      await expect(t.action(internal.emails.deliverToken, { tokenId: row._id })).resolves.toEqual({ status: "skipped" });
      expect(fetchMock).not.toHaveBeenCalled();
    });
  });

  test("provider 5xx is retried with the same idempotency key", async () => {
    await withEnv(async () => {
      const { t, owner } = await setup();
      enableEmail();
      const keys: string[] = [];
      let calls = 0;
      vi.stubGlobal("fetch", vi.fn(async (_url: string, init: RequestInit) => {
        calls += 1;
        keys.push((init.headers as Record<string, string>)["idempotency-key"]!);
        return calls < 2 ? new Response("busy", { status: 503 }) : new Response(JSON.stringify({ id: "re_ok" }), { status: 200 });
      }));
      // Issuing the link schedules its delivery. Run that one instead of racing it with a
      // direct call (on a slow runner the scheduled send won, and the direct call saw "gone").
      // Timers advance with the clock, so the retry's real backoff still resolves.
      vi.useFakeTimers({ shouldAdvanceTime: true });
      try {
        await owner.mutation(api.emails.requestEmailVerification, {});
        await t.finishAllScheduledFunctions(vi.runAllTimers);
      } finally {
        vi.useRealTimers();
      }
      expect((await tokenRows(t))[0]!.tokenHash).not.toBe("");
      expect(calls).toBe(2);
      expect(new Set(keys).size).toBe(1);
      const log = await t.run(async (ctx) => ctx.db.query("emailLog").collect());
      expect(log.at(-1)).toMatchObject({ status: "sent", providerId: "re_ok", category: "company_email_verify" });
    });
  });
});

describe("logo in the header", () => {
  test("Nidus mail shows the Nidus mark; a company shows its raster logo or just its name", async () => {
    const nidus = passwordResetEmail(NIDUS_BRAND, { link: "https://n/x", ttlMs: 60_000, audience: "operator" });
    expect(nidus.html).toContain(`<img src="${NIDUS_EMAIL_LOGO_URL}"`);

    const plain = passwordResetEmail({ ...NIDUS_BRAND, name: "Contoso", logoUrl: null }, { link: "https://n/x", ttlMs: 60_000, audience: "company" });
    expect(plain.html).not.toContain("<img");
    const insecure = passwordResetEmail({ ...NIDUS_BRAND, logoUrl: "javascript:alert(1)" }, { link: "https://n/x", ttlMs: 60_000, audience: "company" });
    expect(insecure.html).not.toContain("<img");

    await withEnv(async () => {
      const { t, ids } = await setup();
      const brandWith = async (type: string) =>
        await t.run(async (ctx) => {
          const storageId = await ctx.storage.store(new Blob(["x"], { type }));
          await ctx.db.patch(ids.companyId, { logoStorageId: storageId, logoBackgroundColor: "#ffffff" });
          return await companyEmailBrand(ctx, (await ctx.db.get(ids.companyId))!);
        });
      // Gmail and Outlook drop SVG, so an SVG logo falls back to the name, never the Nidus mark.
      expect((await brandWith("image/svg+xml")).logoUrl).toBeNull();
      const png = await brandWith("image/png");
      expect(png.logoUrl).toMatch(/^https?:\/\//);
      expect(png.logoBackground).toBe("#ffffff");
    });
  });
});

describe("provider misconfiguration", () => {
  const message = { to: "ada@contoso.example", subject: "s", html: "<p>h</p>", text: "t", category: "company_invite" };

  test("a missing key or from address is not_configured and is logged", async () => {
    await withEnv(async () => {
      const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
      const { fetchMock } = stubResend();
      process.env.ITAM_EMAIL_API_KEY = "re_test_key";
      await expect(sendEmail(message)).resolves.toEqual({ status: "skipped", reason: "not_configured" });
      process.env.ITAM_EMAIL_FROM = "no-at-sign";
      await expect(sendEmail(message)).resolves.toEqual({ status: "skipped", reason: "not_configured" });
      expect(fetchMock).not.toHaveBeenCalled();
      expect(warn).toHaveBeenCalledWith(expect.stringContaining("email is not configured"));
      warn.mockRestore();
    });
  });

  test("a bad key or a bad from address fails loudly without retrying or logging the recipient", async () => {
    await withEnv(async () => {
      enableEmail();
      const error = vi.spyOn(console, "error").mockImplementation(() => {});
      for (const [status, hint] of [[401, "ITAM_EMAIL_API_KEY"], [403, "ITAM_EMAIL_API_KEY"], [422, "ITAM_EMAIL_FROM"]] as const) {
        const fetchMock = vi.fn(async () => new Response(JSON.stringify({ message: "nope" }), { status }));
        vi.stubGlobal("fetch", fetchMock);
        await expect(sendEmail(message)).resolves.toEqual({ status: "failed", reason: "rejected", httpStatus: status });
        expect(fetchMock).toHaveBeenCalledTimes(1);
        expect(error).toHaveBeenLastCalledWith(expect.stringContaining(hint));
      }
      for (const call of error.mock.calls) expect(String(call[0])).not.toContain("ada@contoso.example");
      error.mockRestore();
    });
  });

  test("a failed send lands in emailLog and the operator email health card", async () => {
    await withEnv(async () => {
      const { t, operator } = await setup();
      enableEmail();
      vi.spyOn(console, "error").mockImplementation(() => {});
      vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 422 })));
      const tokenId = await t.run(async (ctx) => {
        const company = await ctx.db.query("tenants").withIndex("by_slug", (q) => q.eq("slug", "contoso")).unique();
        const user = (await ctx.db.query("users").withIndex("by_tenant", (q) => q.eq("tenantId", company!._id)).collect())[0]!;
        const now = Date.now();
        return await ctx.db.insert("emailTokens", {
          purpose: "company_email_verify", email: OWNER_EMAIL, tenantId: company!._id, userId: user._id,
          tokenHash: "", createdAt: now, expiresAt: now + 60_000,
        });
      });
      await t.action(internal.emails.deliverToken, { tokenId });
      const health = await operator.query(api.platformConsole.emailHealth, {});
      expect(health).toMatchObject({ configured: true, ready: true, failed: 1 });
      expect(health.recentFailures[0]).toMatchObject({ category: "company_email_verify", reason: "rejected:422", companySlug: "contoso" });
      expect(JSON.stringify(health)).not.toContain(OWNER_EMAIL);
      vi.restoreAllMocks();
    });
  });
});
