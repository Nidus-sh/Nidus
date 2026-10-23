/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { describe, expect, test } from "vitest";
import { api, internal } from "./_generated/api";
import { createAuth } from "./auth";
import { emailCredentialRejection } from "./lib/platformAuth";
import { hashPassword, verifyPassword } from "./lib/password";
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

const TENANT_A = "11111111-1111-4111-8111-111111111111";
const TENANT_B = "22222222-2222-4222-8222-222222222222";
const TENANT_C = "55555555-5555-4555-8555-555555555555";
const CLIENT_A = "33333333-3333-4333-8333-333333333333";
const CLIENT_B = "44444444-4444-4444-8444-444444444444";
const CLIENT_C = "66666666-6666-4666-8666-666666666666";
const ADMIN_GROUP = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const VIEWER_GROUP = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const ADA_OID = "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee";
const BEA_OID = "ffffffff-ffff-4fff-8fff-ffffffffffff";
const VERA_OID = "12121212-1212-4212-8212-121212121212";
const BOB_OID = "34343434-3434-4434-8434-343434343434";
const EMAIL = "ada@northwind.example";
const PASSWORD_A = "northwind-owner-pass";
const PASSWORD_B = "contoso-owner-pass";

const ENV_KEYS = [
  "ITAM_LOCAL_DEV_BYPASS",
  "ITAM_PLATFORM_ADMIN_EMAIL",
  "ITAM_SIGNUP_ENABLED",
  "MICROSOFT_TENANT_ID",
  "ITAM_BOOTSTRAP_ADMIN_GROUP_ID",
  "SITE_URL",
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

function openSignup() {
  delete process.env.ITAM_LOCAL_DEV_BYPASS;
  delete process.env.ITAM_PLATFORM_ADMIN_EMAIL;
  delete process.env.MICROSOFT_TENANT_ID;
  delete process.env.ITAM_BOOTSTRAP_ADMIN_GROUP_ID;
  process.env.ITAM_SIGNUP_ENABLED = "true";
  process.env.SITE_URL = "https://itam.example";
}

async function provision(
  t: ReturnType<typeof convexTest>,
  args: { name: string; slug: string; entraDirectoryId: string; clientId: string },
) {
  await t.mutation(api.tenants.provision, {
    ...args,
    clientSecret: "company-client-secret",
  });
}

async function syncUser(
  t: ReturnType<typeof convexTest>,
  args: {
    betterAuthUserId: string;
    entraObjectId: string;
    entraTenantId: string;
    displayName: string;
    email?: string;
    groupIds?: string[];
  },
) {
  await t.mutation(internal.authz.applyDirectorySync, {
    betterAuthUserId: args.betterAuthUserId,
    entraObjectId: args.entraObjectId,
    entraTenantId: args.entraTenantId,
    displayName: args.displayName,
    email: args.email,
    groupIds: args.groupIds ?? [],
    source: "graph",
  });
  return t.withIdentity({ subject: args.betterAuthUserId, email: args.email, name: args.displayName });
}

async function enroll(actor: { mutation: Function }, password: string) {
  await actor.mutation(api.ownerRecovery.setPassword, { password });
  const started = await actor.mutation(api.ownerRecovery.beginTotpEnrollment, {});
  await actor.mutation(api.ownerRecovery.confirmTotp, {
    code: await totpCode(started.secret, Date.now()),
  });
  return started.secret as string;
}

describe("company owner recovery", () => {
  test("hashes a password without keeping the plaintext", async () => {
    const hash = await hashPassword(PASSWORD_A);
    expect(hash).not.toContain(PASSWORD_A);
    expect(await verifyPassword(hash, PASSWORD_A)).toBe(true);
    expect(await verifyPassword(hash, PASSWORD_B)).toBe(false);
  });

  test("keeps Better Auth email/password and Entra on their existing paths", async () => {
    const restore = restoreEnv();
    try {
      openSignup();
      const auth = createAuth({});
      void auth.$context.catch(() => undefined);
      expect(auth.options.emailAndPassword?.enabled).toBe(false);
      expect(auth.options.socialProviders).toHaveProperty("microsoft");
      expect(auth.options.plugins?.map((plugin) => plugin.id)).toEqual(
        expect.arrayContaining(["operator-passkey", "owner-recovery"]),
      );
      expect(await emailCredentialRejection({}, "/sign-in/email", EMAIL)).toMatch(/disabled/i);
      expect(await emailCredentialRejection({}, "/callback/microsoft", "vera@northwind.example")).toBeNull();
    } finally {
      restore();
    }
  });

  test("enrolls the signup owner, rejects another company, and leaves Entra after disable", async () => {
    const restore = restoreEnv();
    try {
      openSignup();
      const t = convexTest(schema, modules);
      await provision(t, {
        name: "Northwind",
        slug: "northwind",
        entraDirectoryId: TENANT_A,
        clientId: CLIENT_A,
      });
      const ada = await syncUser(t, {
        betterAuthUserId: "ba-ada",
        entraObjectId: ADA_OID,
        entraTenantId: TENANT_A,
        displayName: "Ada Admin",
        email: EMAIL,
      });
      const northwind = await t.run(async (ctx) =>
        ctx.db.query("tenants").withIndex("by_slug", (q) => q.eq("slug", "northwind")).unique(),
      );
      expect(northwind?.ownerUserId).toBeTruthy();

      await ada.mutation(api.authz.upsertGroupMapping, {
        entraGroupObjectId: VIEWER_GROUP,
        roleKey: "viewer",
      });
      await ada.mutation(api.authz.upsertGroupMapping, {
        entraGroupObjectId: ADMIN_GROUP,
        roleKey: "admin",
      });
      const vera = await syncUser(t, {
        betterAuthUserId: "ba-vera",
        entraObjectId: VERA_OID,
        entraTenantId: TENANT_A,
        displayName: "Vera Viewer",
        email: "vera@northwind.example",
        groupIds: [VIEWER_GROUP],
      });
      const bob = await syncUser(t, {
        betterAuthUserId: "ba-bob",
        entraObjectId: BOB_OID,
        entraTenantId: TENANT_A,
        displayName: "Bob Admin",
        email: "bob@northwind.example",
        groupIds: [ADMIN_GROUP],
      });
      await expect(vera.mutation(api.ownerRecovery.setPassword, { password: PASSWORD_A })).rejects.toThrow(
        /missing permission/i,
      );
      await expect(bob.mutation(api.ownerRecovery.setPassword, { password: PASSWORD_A })).rejects.toThrow(
        /only the company owner/i,
      );
      expect((await vera.query(api.assets.list, {})).assets).toEqual([]);
      expect((await bob.query(api.assets.list, {})).assets).toEqual([]);

      const secretA = await enroll(ada, PASSWORD_A);
      const status = await ada.query(api.ownerRecovery.getStatus, {});
      expect(status.isOwner).toBe(true);
      expect(status.recovery.ready).toBe(true);
      expect(JSON.stringify(status)).not.toContain(secretA);
      expect(JSON.stringify(status)).not.toContain(PASSWORD_A);
      expect(await t.query(api.ownerRecovery.signInAvailable, { slug: "northwind" })).toEqual({
        available: true,
      });
      const currentCode = await totpCode(secretA, Date.now());
      await expect(
        ada.mutation(internal.ownerRecovery.consumeSignIn, {
          slug: "northwind",
          email: EMAIL,
          password: PASSWORD_A,
          code: currentCode === "000000" ? "111111" : "000000",
        }),
      ).rejects.toThrow(/did not match/i);

      await provision(t, {
        name: "Contoso",
        slug: "contoso",
        entraDirectoryId: TENANT_B,
        clientId: CLIENT_B,
      });
      const bea = await syncUser(t, {
        betterAuthUserId: "ba-bea",
        entraObjectId: BEA_OID,
        entraTenantId: TENANT_B,
        displayName: "Bea Owner",
        email: EMAIL,
      });
      const secretB = await enroll(bea, PASSWORD_B);
      await expect(
        t.mutation(internal.ownerRecovery.consumeSignIn, {
          slug: "contoso",
          email: EMAIL,
          password: PASSWORD_A,
          code: await totpCode(secretA, Date.now()),
        }),
      ).rejects.toThrow(/did not match/i);
      await expect(
        t.mutation(internal.ownerRecovery.consumeSignIn, {
          slug: "northwind",
          email: EMAIL,
          password: PASSWORD_B,
          code: await totpCode(secretB, Date.now()),
        }),
      ).rejects.toThrow(/did not match/i);
      await expect(
        t.mutation(internal.ownerRecovery.consumeSignIn, {
          slug: "missing-co",
          email: EMAIL,
          password: PASSWORD_A,
          code: await totpCode(secretA, Date.now()),
        }),
      ).rejects.toThrow(/not available/i);

      const signedIn = await t.mutation(internal.ownerRecovery.consumeSignIn, {
        slug: "northwind",
        email: EMAIL,
        password: PASSWORD_A,
        code: await totpCode(secretA, Date.now()),
      });
      expect(signedIn).toEqual({ betterAuthUserId: "ba-ada", email: EMAIL });
      const otherCompany = await t.mutation(internal.ownerRecovery.consumeSignIn, {
        slug: "contoso",
        email: EMAIL,
        password: PASSWORD_B,
        code: await totpCode(secretB, Date.now()),
      });
      expect(otherCompany.betterAuthUserId).toBe("ba-bea");

      await t.run(async (ctx) => {
        await ctx.db.patch(northwind!._id, { status: "suspended" });
      });
      await expect(
        t.mutation(internal.ownerRecovery.consumeSignIn, {
          slug: "northwind",
          email: EMAIL,
          password: PASSWORD_A,
          code: await totpCode(secretA, Date.now()),
        }),
      ).rejects.toThrow(/not available/i);
      await t.run(async (ctx) => {
        await ctx.db.patch(northwind!._id, { status: "active" });
      });

      await ada.mutation(api.ownerRecovery.disable, {});
      expect(await t.query(api.ownerRecovery.signInAvailable, { slug: "northwind" })).toEqual({
        available: false,
      });
      await expect(
        t.mutation(internal.ownerRecovery.consumeSignIn, {
          slug: "northwind",
          email: EMAIL,
          password: PASSWORD_A,
          code: await totpCode(secretA, Date.now()),
        }),
      ).rejects.toThrow(/not available/i);
      expect((await ada.query(api.assets.list, {})).assets).toEqual([]);
      expect((await vera.query(api.assets.list, {})).assets).toEqual([]);

      const stored = await t.run(async (ctx) => {
        const row = await ctx.db
          .query("ownerRecovery")
          .withIndex("by_company", (q) => q.eq("tenantId", northwind!._id))
          .unique();
        const grants = await ctx.db.query("userRoleGrants").take(20);
        const audits = await ctx.db.query("auditEvents").take(40);
        return { row, grants, audits };
      });
      expect(stored.row?.passwordHash).toBeUndefined();
      expect(stored.row?.totpSecret).toBeUndefined();
      expect(stored.row?.totpEnrolled).toBe(false);
      expect(stored.grants.some((grant) => grant.source === "signup_bootstrap")).toBe(true);
      for (const action of [
        "owner.recovery_enrolled",
        "owner.recovery_totp_verified",
        "owner.recovery_disabled",
        "owner.recovery_signed_in",
      ]) {
        const event = stored.audits.find(
          (row) => row.action === action && row.tenantId === northwind?._id,
        );
        expect(event?.tenantId).toBe(northwind?._id);
        expect(event?.actorUserId).toBe(northwind?.ownerUserId);
      }
      const auditJson = JSON.stringify(stored.audits);
      expect(auditJson).not.toContain(secretA);
      expect(auditJson).not.toContain(secretB);
      expect(auditJson).not.toContain(PASSWORD_A);
      expect(auditJson).not.toContain(PASSWORD_B);
    } finally {
      restore();
    }
  });

  test("moves recovery with ownership and lets an Admin claim a group-bootstrapped company", async () => {
    const restore = restoreEnv();
    try {
      openSignup();
      const t = convexTest(schema, modules);
      await provision(t, {
        name: "Northwind",
        slug: "northwind",
        entraDirectoryId: TENANT_A,
        clientId: CLIENT_A,
      });
      const ada = await syncUser(t, {
        betterAuthUserId: "ba-ada",
        entraObjectId: ADA_OID,
        entraTenantId: TENANT_A,
        displayName: "Ada Admin",
        email: EMAIL,
      });
      await ada.mutation(api.authz.upsertGroupMapping, {
        entraGroupObjectId: ADMIN_GROUP,
        roleKey: "admin",
      });
      const bob = await syncUser(t, {
        betterAuthUserId: "ba-bob",
        entraObjectId: BOB_OID,
        entraTenantId: TENANT_A,
        displayName: "Bob Admin",
        email: "bob@northwind.example",
        groupIds: [ADMIN_GROUP],
      });
      const secret = await enroll(ada, PASSWORD_A);
      const candidates = await ada.query(api.ownerRecovery.getStatus, {});
      const bobCandidate = candidates.transferCandidates.find((person) => person.displayName === "Bob Admin");
      expect(bobCandidate).toBeTruthy();
      await ada.mutation(api.ownerRecovery.transfer, { userId: bobCandidate!.id });
      await expect(ada.mutation(api.ownerRecovery.setPassword, { password: PASSWORD_B })).rejects.toThrow(
        /only the company owner/i,
      );
      await expect(
        t.mutation(internal.ownerRecovery.consumeSignIn, {
          slug: "northwind",
          email: EMAIL,
          password: PASSWORD_A,
          code: await totpCode(secret, Date.now()),
        }),
      ).rejects.toThrow(/not available/i);
      expect((await ada.query(api.assets.list, {})).assets).toEqual([]);
      const bobSecret = await enroll(bob, PASSWORD_B);
      const bobSignIn = await t.mutation(internal.ownerRecovery.consumeSignIn, {
        slug: "northwind",
        email: "bob@northwind.example",
        password: PASSWORD_B,
        code: await totpCode(bobSecret, Date.now()),
      });
      expect(bobSignIn.betterAuthUserId).toBe("ba-bob");

      process.env.MICROSOFT_TENANT_ID = TENANT_C;
      process.env.ITAM_BOOTSTRAP_ADMIN_GROUP_ID = ADMIN_GROUP;
      const claimed = convexTest(schema, modules);
      await claimed.mutation(api.authz.ensureSystemRoles, {});
      const cara = await syncUser(claimed, {
        betterAuthUserId: "ba-cara",
        entraObjectId: ADA_OID,
        entraTenantId: TENANT_C,
        displayName: "Cara Admin",
        email: "cara@fabrikam.example",
        groupIds: [ADMIN_GROUP],
      });
      const before = await claimed.run(async (ctx) => ctx.db.query("tenants").take(5));
      expect(before[0]?.ownerUserId).toBeUndefined();
      await expect(
        claimed.mutation(api.ownerRecovery.claim, {}),
      ).rejects.toThrow(/sign in required/i);
      await cara.mutation(api.ownerRecovery.claim, {});
      const after = await cara.query(api.ownerRecovery.getStatus, {});
      expect(after.isOwner).toBe(true);
      expect(after.canClaim).toBe(false);
      const viewer = await syncUser(claimed, {
        betterAuthUserId: "ba-viewer",
        entraObjectId: VERA_OID,
        entraTenantId: TENANT_C,
        displayName: "Vera Viewer",
        email: "vera@fabrikam.example",
        groupIds: [],
      });
      await expect(viewer.mutation(api.ownerRecovery.claim, {})).rejects.toThrow(/missing permission|already has an owner/i);
    } finally {
      restore();
    }
  });
});
