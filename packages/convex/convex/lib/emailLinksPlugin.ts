import type { GenericCtx } from "@convex-dev/better-auth";
import { APIError, createAuthEndpoint } from "better-auth/api";
import { internal } from "../_generated/api";
import type { DataModel } from "../_generated/dataModel";
import { clientIpFromRequest } from "./clientIp";
import { currentCompanySlug } from "./companyRequest";
import { plausibleToken } from "./email/tokens";
import { hashPassword } from "./password";
import { companyPasswordProblem } from "./tempPassword";
import { INTERNAL_PROVISIONING_SOURCE } from "./internalProvisioning";

type Caller = {
  runQuery: (ref: unknown, args: unknown) => Promise<unknown>;
  runMutation: (ref: unknown, args: unknown) => Promise<unknown>;
};
function caller(ctx: GenericCtx<DataModel>): Caller | null {
  if (!ctx || typeof ctx !== "object" || !("runQuery" in ctx) || typeof ctx.runQuery !== "function" || !("runMutation" in ctx) || typeof ctx.runMutation !== "function") return null;
  return ctx as unknown as Caller;
}
function field(body: unknown, key: string, max: number) {
  if (!body || typeof body !== "object") return null;
  const v = (body as Record<string, unknown>)[key];
  return typeof v === "string" && v.length > 0 && v.length <= max ? v : null;
}
function linkProblem() {
  return APIError.from("BAD_REQUEST", {
    code: "EMAIL_LINK_INVALID",
    message: "This link has expired or was already used. Ask for a new one.",
  });
}
function passwordProblem(message: string) {
  return APIError.from("BAD_REQUEST", { code: "EMAIL_LINK_PASSWORD", message });
}

/**
 * Emailed-link endpoints: "forgot password" requests and setting a password
 * from a reset or invite link, for company users and platform operators.
 * Plaintext passwords stay in these HTTP handlers; Convex functions receive
 * hashes. Requests always answer `{ ok: true }` so they do not reveal
 * whether an account exists, and the email is sent by a scheduled action.
 */
export function emailLinksPlugin(ctx: GenericCtx<DataModel>) {
  return {
    id: "email-links",
    endpoints: {
      requestCompanyPasswordReset: createAuthEndpoint("/company/password-reset/request", { method: "POST" }, async (authCtx) => {
        const bridge = caller(ctx);
        const slug = currentCompanySlug();
        const email = field(authCtx.body, "email", 120)?.trim().toLowerCase() ?? null;
        if (bridge && slug && email) {
          const clientIp = (await clientIpFromRequest(authCtx.request)) ?? undefined;
          await bridge.runMutation(internal.passwordReset.requestCompanyReset, { slug, email, clientIp }).catch(() => null);
        }
        return authCtx.json({ ok: true });
      }),

      completeCompanyPasswordLink: createAuthEndpoint("/company/password-reset/complete", { method: "POST" }, async (authCtx) => {
        const bridge = caller(ctx);
        const slug = currentCompanySlug();
        const token = field(authCtx.body, "token", 64);
        const password = field(authCtx.body, "password", 256);
        if (!bridge || !slug || !token || !plausibleToken(token)) throw linkProblem();
        if (!password) throw passwordProblem("Enter a new password.");
        const material = (await bridge.runQuery(internal.passwordReset.companyTokenMaterial, { token, slug })) as {
          ok: boolean; email: string | null;
        };
        if (!material.ok) throw linkProblem();
        const problem = companyPasswordProblem(password, material.email ?? "");
        if (problem) throw passwordProblem(problem);
        const newPasswordHash = await hashPassword(password);
        const committed = (await bridge.runMutation(internal.passwordReset.commitCompanyToken, { token, slug, newPasswordHash })) as {
          ok: boolean; purpose: string | null;
        };
        if (!committed.ok) throw linkProblem();
        return authCtx.json({ ok: true, purpose: committed.purpose });
      }),

      requestOperatorPasswordReset: createAuthEndpoint("/operator/password-reset/request", { method: "POST" }, async (authCtx) => {
        const bridge = caller(ctx);
        const email = field(authCtx.body, "email", 120)?.trim().toLowerCase() ?? null;
        if (bridge && email) {
          const clientIp = (await clientIpFromRequest(authCtx.request)) ?? undefined;
          await bridge.runMutation(internal.passwordReset.requestOperatorReset, { email, clientIp }).catch(() => null);
        }
        return authCtx.json({ ok: true });
      }),

      completeOperatorPasswordLink: createAuthEndpoint("/operator/password-reset/complete", { method: "POST" }, async (authCtx) => {
        const bridge = caller(ctx);
        const token = field(authCtx.body, "token", 64);
        const password = field(authCtx.body, "password", 256);
        if (!bridge || !token || !plausibleToken(token)) throw linkProblem();
        if (!password) throw passwordProblem("Enter a new password.");
        const material = (await bridge.runQuery(internal.passwordReset.operatorTokenMaterial, { token })) as {
          ok: boolean; purpose: "operator_password_reset" | "operator_invite" | null;
          email: string | null; displayName: string | null; betterAuthUserId: string | null;
        };
        if (!material.ok || !material.email) throw linkProblem();
        if (password.length < 12 || password.length > 128) throw passwordProblem("Password must be 12–128 characters.");
        if (password.toLowerCase() === material.email.toLowerCase()) throw passwordProblem("Choose a password that is not the email address.");
        const adapter = authCtx.context.internalAdapter;
        const passwordHash = await authCtx.context.password.hash(password);
        let userId = material.betterAuthUserId;
        if (!userId) {
          const existing = await adapter.findUserByEmail(material.email).catch(() => null);
          userId = existing?.user.id
            ?? (await adapter.createUser({ email: material.email, name: material.displayName || material.email, emailVerified: true }, INTERNAL_PROVISIONING_SOURCE)).id;
        }
        // Burn the link first: if anything below fails, the person asks again.
        const committed = (await bridge.runMutation(internal.passwordReset.commitOperatorToken, { token, betterAuthUserId: userId })) as { ok: boolean };
        if (!committed.ok) throw linkProblem();
        const accounts = await adapter.findAccounts(userId);
        if (accounts.some((account) => account.providerId === "credential")) {
          await adapter.updatePassword(userId, passwordHash);
        } else {
          await adapter.linkAccount({ userId, providerId: "credential", accountId: userId, password: passwordHash });
        }
        return authCtx.json({ ok: true, purpose: material.purpose });
      }),
    },
  };
}
