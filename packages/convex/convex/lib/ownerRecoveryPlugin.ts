import { APIError, createAuthEndpoint } from "better-auth/api";
import { setSessionCookie } from "better-auth/cookies";
import type { GenericCtx } from "@convex-dev/better-auth";
import { internal } from "../_generated/api";
import type { DataModel } from "../_generated/dataModel";
import { currentCompanySlug } from "./companyRequest";

const MAX_EMAIL = 120;
const MAX_PASSWORD = 128;
const MAX_CODE = 16;

type ConsumeResult = { betterAuthUserId: string; email: string };

type RecoveryCaller = {
  runMutation: (
    ref: typeof internal.ownerRecovery.consumeSignIn,
    args: { slug: string; email: string; password: string; code: string },
  ) => Promise<ConsumeResult>;
};

function recoveryCaller(ctx: GenericCtx<DataModel>) {
  if (!ctx || typeof ctx !== "object" || !("runMutation" in ctx) || typeof ctx.runMutation !== "function") {
    return null;
  }
  return ctx as unknown as RecoveryCaller;
}

function recoveryFailure() {
  return APIError.from("UNAUTHORIZED", {
    code: "OWNER_RECOVERY_FAILED",
    message: "Owner recovery sign-in failed.",
  });
}

function field(body: Record<string, unknown>, key: string, max: number) {
  const value = body[key];
  if (typeof value !== "string" || value.length === 0 || value.length > max) {
    return null;
  }
  return value;
}

/**
 * Exchanges a company owner's password and TOTP code for a Better Auth session
 * on the Entra-linked user. Credentials stay on `ownerRecovery`, scoped by the
 * request company slug. This does not enable Better Auth email/password for
 * other company users.
 */
export function ownerRecoveryPlugin(ctx: GenericCtx<DataModel>) {
  return {
    id: "owner-recovery",
    endpoints: {
      signInOwnerRecovery: createAuthEndpoint(
        "/owner-recovery/sign-in",
        { method: "POST" },
        async (authCtx) => {
          const caller = recoveryCaller(ctx);
          const slug = currentCompanySlug();
          if (!caller || !slug) {
            throw recoveryFailure();
          }
          const body =
            authCtx.body && typeof authCtx.body === "object"
              ? (authCtx.body as Record<string, unknown>)
              : null;
          const email = body ? field(body, "email", MAX_EMAIL) : null;
          const password = body ? field(body, "password", MAX_PASSWORD) : null;
          const code = body ? field(body, "code", MAX_CODE) : null;
          if (!email || !password || !code) {
            throw recoveryFailure();
          }
          let verified: ConsumeResult;
          try {
            verified = await caller.runMutation(internal.ownerRecovery.consumeSignIn, {
              slug,
              email,
              password,
              code,
            });
          } catch {
            throw recoveryFailure();
          }
          const user = await authCtx.context.internalAdapter.findUserById(verified.betterAuthUserId);
          if (!user) {
            throw recoveryFailure();
          }
          const session = await authCtx.context.internalAdapter.createSession(user.id);
          if (!session) {
            throw recoveryFailure();
          }
          await setSessionCookie(authCtx, { session, user });
          return authCtx.json({ ok: true });
        },
      ),
    },
  };
}
