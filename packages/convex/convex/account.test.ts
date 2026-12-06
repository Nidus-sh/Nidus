/// <reference types="vite/client" />
import { resolveCompanyPasskeyCeremony } from "@itam/shared";
import betterAuthTest from "@convex-dev/better-auth/test";
import { convexTest } from "convex-test";
import { describe, expect, test } from "vitest";
import { api, internal } from "./_generated/api";
import { generateRecoveryCodes, hashRecoveryCode, looksLikeRecoveryCode, normalizeRecoveryCode } from "./lib/recoveryCodes";
import { totpCode } from "./lib/totp";
import schema from "./schema";

const modules = import.meta.glob(["./**/*.ts", "!./**/*.test.ts", "!./auth.ts", "!./auth.config.ts", "!./convex.config.ts", "!./http.ts", "!./entra.ts"]);

const OPERATOR = "ops@nidus.example";
const OWNER_EMAIL = "ada@contoso.example";
const ENV_KEYS = ["ITAM_LOCAL_DEV_BYPASS", "ITAM_PLATFORM_ADMIN_EMAIL", "ITAM_SIGNUP_ENABLED", "SITE_URL", "ITAM_EMAIL_API_KEY", "ITAM_EMAIL_FROM", "ITAM_APEX_DOMAIN"] as const;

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
    process.env.ITAM_APEX_DOMAIN = "nidus.localhost";
    await run();
  } finally {
    for (const [key, value] of saved) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
}

/** A Contoso owner who has already replaced the temporary password, signed in as `ba-owner`. */
async function setup() {
  const t = convexTest(schema, modules);
  betterAuthTest.register(t);
  await t.mutation(api.authz.ensureSystemRoles, {});
  await t.mutation(api.platform.bootstrap, { email: OPERATOR, displayName: "Jonathen", bootstrapCode: "test-bootstrap-code-0123456789" });
  const operator = t.withIdentity({ subject: "op-1", email: OPERATOR, name: "Jonathen", sessionId: "sess-op-1" });
  await operator.mutation(api.platform.linkSession, {});
  const started = await operator.mutation(api.platform.beginTotpEnrollment, {});
  await operator.mutation(api.platform.confirmTotp, { code: await totpCode(started.secret, Date.now()) });
  await operator.action(api.platformConsole.provisionTenant, {
    name: "Contoso",
    slug: "contoso",
    ownerName: "Ada Owner",
    ownerEmail: OWNER_EMAIL,
  });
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
  return { t, owner, ids, cred };
}

async function enroll(owner: Awaited<ReturnType<typeof setup>>["owner"]) {
  const started = await owner.mutation(api.account.beginTotpEnrollment, {});
  // The previous time step: still accepted, and leaves the current step free for the test's next code.
  const confirmed = await owner.mutation(api.account.confirmTotpEnrollment, { code: await totpCode(started.secret, Date.now() - 30_000) });
  return { secret: started.secret, recoveryCodes: confirmed.recoveryCodes, status: confirmed.status };
}

describe("recovery codes", () => {
  test("ten distinct codes that normalize and hash consistently", async () => {
    const codes = generateRecoveryCodes();
    expect(codes).toHaveLength(10);
    expect(new Set(codes).size).toBe(10);
    for (const code of codes) {
      expect(code).toMatch(/^[a-z2-9]{5}-[a-z2-9]{5}$/);
      expect(looksLikeRecoveryCode(code)).toBe(true);
    }
    expect(normalizeRecoveryCode("AB CDE-fghij")).toBe("abcdefghij");
    expect(await hashRecoveryCode("ABCDE FGHIJ")).toBe(await hashRecoveryCode("abcde-fghij"));
    expect(looksLikeRecoveryCode("123456")).toBe(false);
  });
});

describe("company passkey ceremony", () => {
  test("accepts company subdomains and the apex, refuses operator and foreign hosts", () => {
    expect(resolveCompanyPasskeyCeremony({ origin: "https://contoso.nidus.sh", apexDomain: "nidus.sh" })).toMatchObject({
      ok: true,
      rpId: "nidus.sh",
    });
    expect(resolveCompanyPasskeyCeremony({ origin: "https://nidus.sh", apexDomain: "nidus.sh" })).toMatchObject({ ok: true });
    expect(resolveCompanyPasskeyCeremony({ origin: "https://platform.nidus.sh", apexDomain: "nidus.sh" }).ok).toBe(false);
    expect(resolveCompanyPasskeyCeremony({ origin: "https://contoso.evil.example", apexDomain: "nidus.sh" }).ok).toBe(false);
    expect(resolveCompanyPasskeyCeremony({ origin: "http://contoso.nidus.sh", apexDomain: "nidus.sh" }).ok).toBe(false);
  });
});

describe("two-step verification for company password users", () => {
  test("enrollment needs a correct code and returns recovery codes once; only hashes are stored", async () => {
    await withEnv(async () => {
      const { owner, cred } = await setup();
      const before = await owner.query(api.account.getMySecurity, {});
      expect(before).toMatchObject({ passwordUser: true, email: OWNER_EMAIL, totpEnabledAt: null, recoveryCodesLeft: 0 });

      await owner.mutation(api.account.beginTotpEnrollment, {});
      const wrong = await owner.mutation(api.account.confirmTotpEnrollment, { code: "000000" });
      expect(wrong.status).toBe("mismatch");
      expect((await cred()).totpEnrolledAt).toBeUndefined();

      const { status, recoveryCodes } = await enroll(owner);
      expect(status).toBe("ok");
      expect(recoveryCodes).toHaveLength(10);
      const stored = await cred();
      expect(stored.totpEnrolledAt).toBeTypeOf("number");
      expect(JSON.stringify(stored)).not.toContain(recoveryCodes[0]);
      const after = await owner.query(api.account.getMySecurity, {});
      expect(after.recoveryCodesLeft).toBe(10);
      expect(JSON.stringify(after)).not.toContain(stored.totpSecret!);
    });
  });

  test("sign-in material asks for a code; a recovery code works exactly once", async () => {
    await withEnv(async () => {
      const { t, owner } = await setup();
      const plain = await t.query(internal.companyUsers.signInMaterial, { slug: "contoso", email: OWNER_EMAIL });
      expect(plain.secondFactor).toBe(false);

      const { secret, recoveryCodes } = await enroll(owner);
      const material = await t.query(internal.companyUsers.signInMaterial, { slug: "contoso", email: OWNER_EMAIL });
      expect(material.secondFactor).toBe(true);

      const viaApp = await t.mutation(internal.account.verifySignInSecondFactor, {
        slug: "contoso",
        email: OWNER_EMAIL,
        code: await totpCode(secret, Date.now()),
      });
      expect(viaApp).toMatchObject({ status: "ok", method: "totp" });
      // The same authenticator code cannot be used twice.
      const replayed = await t.mutation(internal.account.verifySignInSecondFactor, {
        slug: "contoso",
        email: OWNER_EMAIL,
        code: await totpCode(secret, Date.now()),
      });
      expect(replayed.status).toBe("mismatch");

      const code = recoveryCodes[3]!.toUpperCase();
      const first = await t.mutation(internal.account.verifySignInSecondFactor, { slug: "contoso", email: OWNER_EMAIL, code });
      expect(first).toMatchObject({ status: "ok", method: "recovery" });
      const again = await t.mutation(internal.account.verifySignInSecondFactor, { slug: "contoso", email: OWNER_EMAIL, code });
      expect(again.status).toBe("mismatch");
      expect((await owner.query(api.account.getMySecurity, {})).recoveryCodesLeft).toBe(9);

      // Another company's slug never reaches this credential.
      const elsewhere = await t.mutation(internal.account.verifySignInSecondFactor, {
        slug: "fabrikam",
        email: OWNER_EMAIL,
        code: await totpCode(secret, Date.now()),
      });
      expect(elsewhere.status).toBe("unavailable");
    });
  });

  test("wrong codes back off, and the lock holds even for a right code", async () => {
    await withEnv(async () => {
      const { t, owner } = await setup();
      const { secret } = await enroll(owner);
      let last = null as null | { status: string; retryAt: number | null };
      for (let i = 0; i < 5; i += 1) {
        last = await t.mutation(internal.account.verifySignInSecondFactor, { slug: "contoso", email: OWNER_EMAIL, code: "000000" });
      }
      expect(last).toMatchObject({ status: "mismatch" });
      expect(last!.retryAt).toBeTypeOf("number");
      const locked = await t.mutation(internal.account.verifySignInSecondFactor, {
        slug: "contoso",
        email: OWNER_EMAIL,
        code: await totpCode(secret, Date.now()),
      });
      expect(locked.status).toBe("locked");
    });
  });

  test("turning it off needs a valid code; new recovery codes replace the old ones", async () => {
    await withEnv(async () => {
      const { owner, cred } = await setup();
      const { secret, recoveryCodes } = await enroll(owner);

      const regenerated = await owner.mutation(api.account.regenerateRecoveryCodes, { code: await totpCode(secret, Date.now()) });
      expect(regenerated.status).toBe("ok");
      expect(regenerated.recoveryCodes).toHaveLength(10);
      const oldCode = await owner.mutation(api.account.disableTotp, { code: recoveryCodes[0]! });
      expect(oldCode.status).toBe("mismatch");
      expect((await cred()).totpEnrolledAt).toBeTypeOf("number");

      const off = await owner.mutation(api.account.disableTotp, { code: regenerated.recoveryCodes[0]! });
      expect(off.status).toBe("ok");
      const stored = await cred();
      expect(stored.totpEnrolledAt).toBeUndefined();
      expect(stored.totpSecret).toBeUndefined();
      expect(stored.recoveryCodeHashes).toBeUndefined();
    });
  });

  test("an admin password reset clears two-step verification", async () => {
    await withEnv(async () => {
      const { t, owner, ids, cred } = await setup();
      await enroll(owner);
      await owner.mutation(api.companyUsers.resetUserPassword, { userId: ids.userId, password: "a brand new passphrase" });
      const stored = await cred();
      expect(stored.totpEnrolledAt).toBeUndefined();
      expect(stored.totpSecret).toBeUndefined();
      const material = await t.query(internal.companyUsers.signInMaterial, { slug: "contoso", email: OWNER_EMAIL });
      expect(material.secondFactor).toBe(false);
      const activity = await owner.query(api.account.myRecentActivity, {});
      expect(activity.map((row) => row.action)).toContain("auth.company_totp_enabled");
    });
  });

  test("users without a company password cannot use these settings", async () => {
    await withEnv(async () => {
      const { t, owner, ids } = await setup();
      await t.run(async (ctx) => {
        const row = await ctx.db.query("companyCredentials").withIndex("by_user", (q) => q.eq("userId", ids.userId)).unique();
        await ctx.db.patch(row!._id, { disabledAt: Date.now() });
      });
      const security = await owner.query(api.account.getMySecurity, {});
      expect(security.passwordUser).toBe(false);
      await expect(owner.mutation(api.account.beginTotpEnrollment, {})).rejects.toThrow(/Microsoft/);
      await expect(
        owner.mutation(api.account.beginPasskeyRegistration, { origin: "http://localhost:43123" }),
      ).rejects.toThrow(/Microsoft/);
    });
  });
});

describe("company passkeys", () => {
  test("registration starts only on a company-capable origin and is bound to the user", async () => {
    await withEnv(async () => {
      const { t, owner, ids } = await setup();
      await expect(
        owner.mutation(api.account.beginPasskeyRegistration, { origin: "https://evil.example" }),
      ).rejects.toThrow(/not available/);
      const started = await owner.mutation(api.account.beginPasskeyRegistration, { origin: "http://localhost:43123" });
      expect(started).toMatchObject({ rpId: "localhost", userDisplayName: "Ada Owner" });
      expect(started.userName).toContain("contoso");
      const challenge = await t.run(async (ctx) => await ctx.db.query("companyPasskeyChallenges").collect());
      expect(challenge).toHaveLength(1);
      expect(challenge[0]).toMatchObject({ purpose: "register", userId: ids.userId });

      const auth = await t.mutation(api.account.beginPasskeyAuthentication, { origin: "http://localhost:43123" });
      expect(auth.rpId).toBe("localhost");
    });
  });

  test("an assertion for an unknown credential is refused", async () => {
    await withEnv(async () => {
      const { t } = await setup();
      await expect(
        t.mutation(internal.account.consumePasskeyAssertion, {
          slug: "contoso",
          credentialId: "AAAA",
          clientDataJSON: "AAAA",
          authenticatorData: "AAAA",
          signature: "AAAA",
        }),
      ).rejects.toThrow(/Passkey sign-in failed/);
    });
  });
});
