import type { GenericCtx } from "@convex-dev/better-auth";
import { APIError, createAuthEndpoint } from "better-auth/api";
import { setSessionCookie } from "better-auth/cookies";
import { internal } from "../_generated/api";
import type { DataModel } from "../_generated/dataModel";
import { clientIpFromRequest } from "./clientIp";
import { currentCompanySlug } from "./companyRequest";
import { verifyPassword } from "./password";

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
        const clientIp = clientIpFromRequest(authCtx.request) ?? undefined;
        try {
          const gate = (await bridge.runQuery(internal.companyUsers.signInGate, { slug, email, clientIp, nowMs })) as { allowed: boolean };
          if (!gate.allowed) throw failure();
          const material = (await bridge.runQuery(internal.companyUsers.signInMaterial, { slug, email })) as {
            ready: boolean; betterAuthUserId: string | null; email: string | null; displayName: string | null; passwordHash: string | null; userId: string | null;
          };
          const matched = Boolean(material.ready && material.passwordHash && (await verifyPassword(material.passwordHash, password)));
          const committed = (await bridge.runMutation(internal.companyUsers.commitSignIn, { slug, email, clientIp, matched, nowMs })) as {
            status: string; betterAuthUserId: string | null; email: string | null; displayName: string | null; userId: string | null;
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
              user = await authCtx.context.internalAdapter.createUser({ email: synthetic, name: committed.displayName ?? committed.email ?? "Company user", emailVerified: false });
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
          return authCtx.json({ ok: true });
        } catch (error) {
          if (error instanceof APIError) throw error;
          throw failure();
        }
      }),
    },
  };
}
