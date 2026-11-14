import { APIError, createAuthEndpoint, getAuthoritativeSessionFromCtx } from "better-auth/api";
import { setSessionCookie } from "better-auth/cookies";
import type { GenericCtx } from "@convex-dev/better-auth";
import { ConvexError } from "convex/values";
import { internal } from "../_generated/api";
import type { DataModel } from "../_generated/dataModel";
import { clientIpFromRequest } from "./clientIp";
import { currentCompanySlug } from "./companyRequest";
import {
  acceptableRecoveryPassword,
  recoveryCredentialsCounter,
} from "./ownerRecoveryVerify";
import { hashPassword } from "./password";
import { totpMatchCounter } from "./totp";

const MAX_EMAIL = 120;
const MAX_PASSWORD = 128;
const MAX_CODE = 16;

const OWNER_ONLY = "Only the company owner can manage owner recovery.";
const PASSWORD_RULE = "Password must be 12–128 characters.";
const PASSWORD_EMAIL = "Choose a password that is not the owner email.";
const NEED_EMAIL = "The owner account needs an email before recovery can be enrolled.";
const CODE_MISMATCH = "That verification code did not match.";

const SAFE_MESSAGES = new Set([OWNER_ONLY, PASSWORD_RULE, PASSWORD_EMAIL, NEED_EMAIL, CODE_MISMATCH]);

type RecoveryCaller = {
  runQuery: (ref: unknown, args: unknown) => Promise<unknown>;
  runMutation: (ref: unknown, args: unknown) => Promise<unknown>;
};

type SignInCommit = {
  status: "ok" | "mismatch" | "unavailable" | "locked";
  betterAuthUserId: string | null;
  email: string | null;
};

function recoveryCaller(ctx: GenericCtx<DataModel>) {
  if (
    !ctx ||
    typeof ctx !== "object" ||
    !("runMutation" in ctx) ||
    typeof ctx.runMutation !== "function" ||
    !("runQuery" in ctx) ||
    typeof ctx.runQuery !== "function"
  ) {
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

function safeFailure(error: unknown, fallback: string) {
  if (error instanceof ConvexError && error.data && typeof error.data === "object" && "message" in error.data) {
    const message = error.data.message;
    if (typeof message === "string" && SAFE_MESSAGES.has(message)) {
      return APIError.from("BAD_REQUEST", { code: "OWNER_RECOVERY_REJECTED", message });
    }
  }
  return APIError.from("BAD_REQUEST", { code: "OWNER_RECOVERY_REJECTED", message: fallback });
}

function field(body: Record<string, unknown>, key: string, max: number) {
  const value = body[key];
  if (typeof value !== "string" || value.length === 0 || value.length > max) {
    return null;
  }
  return value;
}

function bodyOf(body: unknown) {
  return body && typeof body === "object" ? (body as Record<string, unknown>) : null;
}

async function optionalIp(request: Request | undefined) {
  return (await clientIpFromRequest(request)) ?? undefined;
}

/**
 * Owner recovery HTTP endpoints. The password and one-time code stay in the
 * HTTP body. Convex queries and mutations receive only a company, an email or
 * session id, a client IP, and a boolean or password hash.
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
          const body = bodyOf(authCtx.body);
          const email = body ? field(body, "email", MAX_EMAIL) : null;
          const password = body ? field(body, "password", MAX_PASSWORD) : null;
          const code = body ? field(body, "code", MAX_CODE) : null;
          if (!caller || !slug || !email || !password || !code) {
            throw recoveryFailure();
          }
          const nowMs = Date.now();
          const clientIp = await optionalIp(authCtx.request);
          try {
            const gate = (await caller.runQuery(internal.ownerRecovery.signInGate, {
              slug,
              email,
              clientIp,
              nowMs,
            })) as { allowed: boolean };
            if (!gate.allowed) {
              throw recoveryFailure();
            }
            const material = (await caller.runQuery(internal.ownerRecovery.signInMaterial, {
              slug,
              email,
            })) as {
              ready: boolean;
              email: string | null;
              passwordHash: string | null;
              totpSecret: string | null;
            };
            const counter = material.ready
              ? await recoveryCredentialsCounter(material, { email, password, code, nowMs })
              : null;
            const verified = (await caller.runMutation(internal.ownerRecovery.commitSignIn, {
              slug,
              email,
              clientIp,
              matched: counter !== null,
              ...(counter !== null ? { counter } : {}),
              nowMs,
            })) as SignInCommit;
            if (verified.status !== "ok" || !verified.betterAuthUserId || !verified.email) {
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
          } catch (error) {
            if (error instanceof APIError) {
              throw error;
            }
            throw recoveryFailure();
          }
        },
      ),
      setOwnerRecoveryPassword: createAuthEndpoint(
        "/owner-recovery/password",
        { method: "POST" },
        async (authCtx) => {
          const caller = recoveryCaller(ctx);
          const slug = currentCompanySlug();
          const session = await getAuthoritativeSessionFromCtx(authCtx);
          const password = field(bodyOf(authCtx.body) ?? {}, "password", MAX_PASSWORD);
          if (!caller || !slug || !session?.user.id) {
            throw APIError.from("UNAUTHORIZED", { code: "OWNER_RECOVERY_REJECTED", message: OWNER_ONLY });
          }
          if (!password || !acceptableRecoveryPassword(password)) {
            throw APIError.from("BAD_REQUEST", { code: "OWNER_RECOVERY_REJECTED", message: PASSWORD_RULE });
          }
          try {
            const owner = (await caller.runQuery(internal.ownerRecovery.sessionOwner, {
              slug,
              betterAuthUserId: session.user.id,
            })) as { email: string | null; isOwner: boolean };
            if (!owner.isOwner) {
              throw APIError.from("FORBIDDEN", { code: "OWNER_RECOVERY_REJECTED", message: OWNER_ONLY });
            }
            if (!owner.email) {
              throw APIError.from("BAD_REQUEST", { code: "OWNER_RECOVERY_REJECTED", message: NEED_EMAIL });
            }
            if (password.toLowerCase() === owner.email) {
              throw APIError.from("BAD_REQUEST", { code: "OWNER_RECOVERY_REJECTED", message: PASSWORD_EMAIL });
            }
            const passwordHash = await hashPassword(password);
            await caller.runMutation(internal.ownerRecovery.storePasswordForSession, {
              slug,
              betterAuthUserId: session.user.id,
              passwordHash,
            });
            return authCtx.json({ passwordSet: true });
          } catch (error) {
            if (error instanceof APIError) {
              throw error;
            }
            throw safeFailure(error, PASSWORD_RULE);
          }
        },
      ),
      confirmOwnerRecoveryTotp: createAuthEndpoint(
        "/owner-recovery/confirm-totp",
        { method: "POST" },
        async (authCtx) => {
          const caller = recoveryCaller(ctx);
          const slug = currentCompanySlug();
          const session = await getAuthoritativeSessionFromCtx(authCtx);
          const code = field(bodyOf(authCtx.body) ?? {}, "code", MAX_CODE);
          if (!caller || !slug || !session?.user.id) {
            throw APIError.from("UNAUTHORIZED", { code: "OWNER_RECOVERY_REJECTED", message: OWNER_ONLY });
          }
          if (!code) {
            throw APIError.from("BAD_REQUEST", { code: "OWNER_RECOVERY_REJECTED", message: CODE_MISMATCH });
          }
          const nowMs = Date.now();
          const clientIp = await optionalIp(authCtx.request);
          try {
            const gate = (await caller.runQuery(internal.ownerRecovery.enrollmentGate, {
              slug,
              betterAuthUserId: session.user.id,
              clientIp,
              nowMs,
            })) as { allowed: boolean };
            if (!gate.allowed) {
              throw APIError.from("BAD_REQUEST", { code: "OWNER_RECOVERY_REJECTED", message: CODE_MISMATCH });
            }
            const material = (await caller.runQuery(internal.ownerRecovery.enrollmentMaterial, {
              slug,
              betterAuthUserId: session.user.id,
            })) as { pending: boolean; totpSecret: string | null };
            const counter =
              material.pending && material.totpSecret ? await totpMatchCounter(material.totpSecret, code, nowMs) : null;
            const result = (await caller.runMutation(internal.ownerRecovery.commitEnrollment, {
              slug,
              betterAuthUserId: session.user.id,
              clientIp,
              matched: counter !== null,
              ...(counter !== null ? { counter } : {}),
              nowMs,
            })) as { status: "ok" | "mismatch" | "unavailable" | "locked" };
            if (result.status !== "ok") {
              throw APIError.from("BAD_REQUEST", { code: "OWNER_RECOVERY_REJECTED", message: CODE_MISMATCH });
            }
            return authCtx.json({ enrolled: true });
          } catch (error) {
            if (error instanceof APIError) {
              throw error;
            }
            throw safeFailure(error, CODE_MISMATCH);
          }
        },
      ),
    },
  };
}
