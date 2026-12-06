import type { GenericCtx } from "@convex-dev/better-auth";
import { APIError, createAuthEndpoint, getSessionFromCtx } from "better-auth/api";
import { setSessionCookie } from "better-auth/cookies";
import { internal } from "../_generated/api";
import type { DataModel } from "../_generated/dataModel";
import { clientIpFromRequest } from "./clientIp";
import { currentCompanySlug } from "./companyRequest";
import { hashPassword, verifyPassword } from "./password";
import { companyPasswordProblem } from "./tempPassword";
import { INTERNAL_PROVISIONING_SOURCE } from "./internalProvisioning";

const FAILURE = "Sign-in failed.";

type Caller = {
  runQuery: (ref: unknown, args: unknown) => Promise<unknown>;
  runMutation: (ref: unknown, args: unknown) => Promise<unknown>;
};
function caller(ctx: GenericCtx<DataModel>): Caller | null {
  if (!ctx || typeof ctx !== "object" || !("runQuery" in ctx) || typeof ctx.runQuery !== "function" || !("runMutation" in ctx) || typeof ctx.runMutation !== "function") return null;
  return ctx as unknown as Caller;
}
function failure() {
  return APIError.from("UNAUTHORIZED", { code: "COMPANY_SIGN_IN_FAILED", message: FAILURE });
}
function changeProblem(message: string) {
  return APIError.from("BAD_REQUEST", { code: "COMPANY_PASSWORD_CHANGE_FAILED", message });
}
function tooMany() {
  return APIError.from("TOO_MANY_REQUESTS", { code: "COMPANY_PASSWORD_CHANGE_LOCKED", message: "Too many attempts. Wait a few minutes and try again." });
}
function codeWrong() {
  return APIError.from("UNAUTHORIZED", { code: "COMPANY_SECOND_FACTOR_FAILED", message: "That verification code is not right. Try the current code from your app, or a recovery code." });
}
function codeLocked() {
  return APIError.from("TOO_MANY_REQUESTS", { code: "COMPANY_SECOND_FACTOR_LOCKED", message: "Too many codes tried. Wait a few minutes and try again." });
}
function passkeyFailure() {
  return APIError.from("UNAUTHORIZED", { code: "COMPANY_PASSKEY_FAILED", message: "Passkey sign-in failed. Use a passkey saved for this company, or sign in with your password." });
}
function field(body: unknown, key: string, max: number) {
  if (!body || typeof body !== "object") return null;
  const v = (body as Record<string, unknown>)[key];
  return typeof v === "string" && v.length > 0 && v.length <= max ? v : null;
}

/**
 * Company email/password sign-in. The company comes from the host /
 * x-itam-company routing (currentCompanySlug), never from the body, so the
 * same email in another company cannot be reached from this host.
 * On success a Better Auth session is created for the Nidus user; a pending
 * user is materialised as a Better Auth user with a synthetic unique email
 * (the real email stays on the Nidus user/credential, scoped to the company).
 */
export function companySignInPlugin(ctx: GenericCtx<DataModel>) {
  return {
    id: "company-sign-in",
    endpoints: {
      signInCompany: createAuthEndpoint("/company/sign-in", { method: "POST" }, async (authCtx) => {
        const bridge = caller(ctx);
        const slug = currentCompanySlug();
        const email = field(authCtx.body, "email", 120)?.trim().toLowerCase() ?? null;
        const password = field(authCtx.body, "password", 128);
        if (!bridge || !slug || !email || !password) throw failure();
        const nowMs = Date.now();
        const clientIp = (await clientIpFromRequest(authCtx.request)) ?? undefined;
        try {
          const gate = (await bridge.runQuery(internal.companyUsers.signInGate, { slug, email, clientIp, nowMs })) as { allowed: boolean };
          if (!gate.allowed) throw failure();
          const material = (await bridge.runQuery(internal.companyUsers.signInMaterial, { slug, email })) as {
            ready: boolean; betterAuthUserId: string | null; email: string | null; displayName: string | null; passwordHash: string | null; userId: string | null;
            secondFactor: boolean;
          };
          const matched = Boolean(material.ready && material.passwordHash && (await verifyPassword(material.passwordHash, password)));
          let secondFactorMethod: "totp" | "recovery" | null = null;
          if (matched && material.secondFactor) {
            // Right password, two-step verification on: no session without a code.
            const code = field(authCtx.body, "code", 40);
            if (!code) {
              return authCtx.json({ ok: false, secondFactorRequired: true });
            }
            const checked = (await bridge.runMutation(internal.account.verifySignInSecondFactor, { slug, email, code, nowMs })) as {
              status: "ok" | "mismatch" | "locked" | "unavailable"; method: "totp" | "recovery" | null;
            };
            if (checked.status === "locked") throw codeLocked();
            if (checked.status === "mismatch") throw codeWrong();
            if (checked.status !== "ok") throw failure();
            secondFactorMethod = checked.method;
          }
          const committed = (await bridge.runMutation(internal.companyUsers.commitSignIn, {
            slug, email, clientIp, matched, nowMs, ...(secondFactorMethod ? { secondFactor: secondFactorMethod } : {}),
          })) as {
            status: string; betterAuthUserId: string | null; email: string | null; displayName: string | null; userId: string | null;
            mustChangePassword?: boolean;
          };
          if (committed.status !== "ok" || !committed.betterAuthUserId || !committed.userId) throw failure();

          let user = null as null | { id: string };
          const existingId = committed.betterAuthUserId;
          if (!existingId.startsWith("pending:")) {
            try { user = await authCtx.context.internalAdapter.findUserById(existingId); } catch { user = null; }
          }
          if (!user) {
            const synthetic = `${committed.userId}@company-users.nidus.local`;
            const foundByEmail = await authCtx.context.internalAdapter.findUserByEmail(synthetic).catch(() => null);
            if (foundByEmail) {
              user = foundByEmail.user as { id: string };
            } else {
              user = await authCtx.context.internalAdapter.createUser({ email: synthetic, name: committed.displayName ?? committed.email ?? "Company user", emailVerified: false }, INTERNAL_PROVISIONING_SOURCE);
            }
            if (user.id !== existingId) {
              await bridge.runMutation(internal.companyUsers.bindBetterAuthUser, { userId: committed.userId, betterAuthUserId: user.id });
            }
          }
          const fullUser = await authCtx.context.internalAdapter.findUserById(user.id);
          if (!fullUser) throw failure();
          const session = await authCtx.context.internalAdapter.createSession(fullUser.id);
          if (!session) throw failure();
          await setSessionCookie(authCtx, { session, user: fullUser });
          // Clients route straight to the change-password screen when true.
          return authCtx.json({ ok: true, mustChangePassword: committed.mustChangePassword === true });
        } catch (error) {
          if (error instanceof APIError) throw error;
          throw failure();
        }
      }),
      /**
       * Company passkey sign-in. The assertion is verified in Convex
       * (account.consumePasskeyAssertion), which also checks the passkey
       * belongs to this host's company. A passkey stands in for password and
       * code together.
       */
      signInCompanyPasskey: createAuthEndpoint("/company/passkey/sign-in", { method: "POST" }, async (authCtx) => {
        const bridge = caller(ctx);
        const slug = currentCompanySlug();
        const credentialId = field(authCtx.body, "credentialId", 1024);
        const clientDataJSON = field(authCtx.body, "clientDataJSON", 4096);
        const authenticatorData = field(authCtx.body, "authenticatorData", 1024);
        const signature = field(authCtx.body, "signature", 1024);
        if (!bridge || !slug || !credentialId || !clientDataJSON || !authenticatorData || !signature) throw passkeyFailure();
        let verified: { betterAuthUserId: string; mustChangePassword: boolean };
        try {
          verified = (await bridge.runMutation(internal.account.consumePasskeyAssertion, {
            slug, credentialId, clientDataJSON, authenticatorData, signature,
          })) as { betterAuthUserId: string; mustChangePassword: boolean };
        } catch {
          throw passkeyFailure();
        }
        const user = await authCtx.context.internalAdapter.findUserById(verified.betterAuthUserId).catch(() => null);
        if (!user) throw passkeyFailure();
        const session = await authCtx.context.internalAdapter.createSession(user.id);
        if (!session) throw passkeyFailure();
        await setSessionCookie(authCtx, { session, user });
        return authCtx.json({ ok: true, mustChangePassword: verified.mustChangePassword });
      }),
      /**
       * Change the signed-in company user's password. Required after an
       * operator-issued temporary password (mustChangePassword); also works
       * any time. Plaintext stays in this endpoint: Convex functions get the
       * verify result and the new hash only, and the flag clears only after
       * the new hash is stored.
       */
      changeCompanyPassword: createAuthEndpoint("/company/change-password", { method: "POST" }, async (authCtx) => {
        const bridge = caller(ctx);
        const session = await getSessionFromCtx(authCtx).catch(() => null);
        if (!bridge || !session) {
          throw APIError.from("UNAUTHORIZED", { code: "COMPANY_PASSWORD_CHANGE_FAILED", message: "Sign in again, then change your password." });
        }
        const currentPassword = field(authCtx.body, "currentPassword", 128);
        const newPassword = field(authCtx.body, "newPassword", 256);
        if (!currentPassword || !newPassword) {
          throw changeProblem("Enter your current password and a new password.");
        }
        const nowMs = Date.now();
        const betterAuthUserId = session.user.id;
        const material = (await bridge.runQuery(internal.companyUsers.passwordChangeMaterial, { betterAuthUserId, nowMs })) as {
          ready: boolean; email: string | null; passwordHash: string | null; retryAt: number | null;
        };
        if (material.retryAt) throw tooMany();
        if (!material.ready || !material.passwordHash) {
          throw changeProblem("Password sign-in is not available for this account.");
        }
        const problem = companyPasswordProblem(newPassword, material.email ?? "");
        if (problem) throw changeProblem(problem);
        if (newPassword === currentPassword) {
          throw changeProblem("Choose a new password that is different from the current one.");
        }
        const matched = await verifyPassword(material.passwordHash, currentPassword);
        const newPasswordHash = matched ? await hashPassword(newPassword) : undefined;
        const committed = (await bridge.runMutation(internal.companyUsers.commitPasswordChange, {
          betterAuthUserId,
          matched,
          expectedPasswordHash: material.passwordHash,
          ...(newPasswordHash ? { newPasswordHash } : {}),
          nowMs,
          currentSessionId: session.session.id,
        })) as { status: "ok" | "mismatch" | "unavailable" | "locked" | "stale"; sessionsRevoked?: number };
        if (committed.status === "locked") throw tooMany();
        if (committed.status === "mismatch") throw changeProblem("The current password is not right.");
        if (committed.status === "stale") throw changeProblem("Your password was just reset. Use the newest temporary password.");
        if (committed.status !== "ok") throw changeProblem("Password sign-in is not available for this account.");
        // Every other session ended in the commit. This device moves to a
        // fresh session now; the old one is retired after a grace period, so
        // a copied cookie stops working too, and this tab is not signed out
        // while its current Convex token is still in use.
        const fresh = await authCtx.context.internalAdapter.createSession(session.user.id);
        if (fresh) {
          await setSessionCookie(authCtx, { session: fresh, user: session.user });
        }
        return authCtx.json({ ok: true, otherSessionsSignedOut: committed.sessionsRevoked ?? 0, sessionRotated: Boolean(fresh) });
      }),
    },
  };
}
