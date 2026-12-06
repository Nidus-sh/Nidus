import { APIError, createAuthEndpoint, getAuthoritativeSessionFromCtx } from "better-auth/api";
import { setSessionCookie } from "better-auth/cookies";
import type { GenericCtx } from "@convex-dev/better-auth";
import { internal } from "../_generated/api";
import type { DataModel } from "../_generated/dataModel";
import { clientIpFromRequest } from "./clientIp";
import { verifyPassword } from "./password";
import { totpMatchCounter } from "./totp";
import { INTERNAL_PROVISIONING_SOURCE } from "./internalProvisioning";

const MAX_EMAIL = 120;
const MAX_PASSWORD = 128;
const MAX_CODE = 16;
const MAX_SETUP = 80;
const FAILURE = "Operator sign-in failed.";

type SignInCaller = {
  runQuery: (ref: unknown, args: unknown) => Promise<unknown>;
  runMutation: (ref: unknown, args: unknown) => Promise<unknown>;
};

type PasswordCommit = {
  status: "ok" | "mismatch" | "unavailable" | "locked";
  next: "enroll" | "totp" | null;
  email: string | null;
};

type TotpCommit = {
  status: "ok" | "mismatch" | "unavailable" | "locked";
};

type Material = {
  kind: "absent" | "setup" | "password";
  email: string | null;
  displayName: string | null;
  setupCodeHash: string | null;
  betterAuthUserId: string | null;
};

function caller(ctx: GenericCtx<DataModel>) {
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
  return ctx as unknown as SignInCaller;
}

function failure() {
  return APIError.from("UNAUTHORIZED", { code: "OPERATOR_SIGN_IN_FAILED", message: FAILURE });
}

function field(body: Record<string, unknown> | null, key: string, max: number) {
  if (!body) {
    return null;
  }
  const value = body[key];
  if (typeof value !== "string" || value.length === 0 || value.length > max) {
    return null;
  }
  return value;
}

function optionalField(body: Record<string, unknown> | null, key: string, max: number) {
  if (!body || !(key in body) || body[key] === undefined || body[key] === "") {
    return undefined;
  }
  return field(body, key, max);
}

function bodyOf(body: unknown) {
  return body && typeof body === "object" ? (body as Record<string, unknown>) : null;
}

function acceptablePassword(password: string, email: string) {
  return password.length >= 12 && password.length <= MAX_PASSWORD && password.toLowerCase() !== email.toLowerCase();
}

type AuthUser = {
  id: string;
  email: string;
  name: string;
  emailVerified: boolean;
  createdAt: Date;
  updatedAt: Date;
  image?: string | null;
};
type CredentialAccount = { providerId: string; password?: string | null };

/**
 * Operator password and TOTP HTTP routes. The password, setup code, and
 * one-time code stay in the HTTP body. Convex receives a boolean.
 */
export function operatorSignInPlugin(ctx: GenericCtx<DataModel>) {
  return {
    id: "operator-sign-in",
    endpoints: {
      signInOperator: createAuthEndpoint(
        "/operator/sign-in",
        { method: "POST" },
        async (authCtx) => {
          const bridge = caller(ctx);
          const body = bodyOf(authCtx.body);
          const email = field(body, "email", MAX_EMAIL)?.trim().toLowerCase() ?? null;
          const password = field(body, "password", MAX_PASSWORD);
          const setupCode = optionalField(body, "setupCode", MAX_SETUP) ?? undefined;
          if (!bridge || !email || !password) {
            throw failure();
          }
          const nowMs = Date.now();
          const clientIp = (await clientIpFromRequest(authCtx.request)) ?? undefined;
          try {
            const gate = (await bridge.runQuery(internal.operatorSignIn.signInGate, {
              email,
              clientIp,
              nowMs,
            })) as { allowed: boolean };
            if (!gate.allowed) {
              throw failure();
            }
            const material = (await bridge.runQuery(internal.operatorSignIn.signInMaterial, {
              email,
            })) as Material;
            const verified = await verifyOperatorPassword(authCtx, material, { email, password, setupCode });
            const committed = (await bridge.runMutation(internal.operatorSignIn.commitPassword, {
              email,
              clientIp,
              matched: verified.ok,
              ...(verified.userId ? { betterAuthUserId: verified.userId } : {}),
              nowMs,
            })) as PasswordCommit;
            if (committed.status !== "ok" || !committed.email || !verified.user) {
              throw failure();
            }
            const session = await authCtx.context.internalAdapter.createSession(verified.user.id);
            if (!session) {
              throw failure();
            }
            await setSessionCookie(authCtx, { session, user: verified.user });
            return authCtx.json({ ok: true, next: committed.next });
          } catch (error) {
            if (error instanceof APIError) {
              throw error;
            }
            throw failure();
          }
        },
      ),
      confirmOperatorTotp: totpEndpoint(ctx, "/operator/confirm-totp", "enroll"),
      verifyOperatorTotp: totpEndpoint(ctx, "/operator/verify-totp", "verify"),
      replaceOperatorTotp: totpEndpoint(ctx, "/operator/replace-totp", "replace"),
    },
  };
}

function totpEndpoint(ctx: GenericCtx<DataModel>, path: string, purpose: "enroll" | "verify" | "replace") {
  return createAuthEndpoint(path, { method: "POST" }, async (authCtx) => {
    const bridge = caller(ctx);
    const session = await getAuthoritativeSessionFromCtx(authCtx);
    const code = field(bodyOf(authCtx.body), "code", MAX_CODE);
    if (!bridge || !session?.user.id || !code) {
      throw failure();
    }
    const nowMs = Date.now();
    const clientIp = (await clientIpFromRequest(authCtx.request)) ?? undefined;
    try {
      const gate = (await bridge.runQuery(internal.operatorSignIn.totpGate, {
        betterAuthUserId: session.user.id,
        clientIp,
        nowMs,
      })) as { allowed: boolean };
      if (!gate.allowed) {
        throw failure();
      }
      const material = (await bridge.runQuery(internal.operatorSignIn.totpMaterial, {
        betterAuthUserId: session.user.id,
        purpose,
      })) as { pending: boolean; secret: string | null };
      const counter =
        material.pending && material.secret ? await totpMatchCounter(material.secret, code, nowMs) : null;
      const committed = (await bridge.runMutation(internal.operatorSignIn.commitTotp, {
        betterAuthUserId: session.user.id,
        purpose,
        matched: counter !== null,
        ...(counter !== null ? { counter } : {}),
        sessionId: session.session.id,
        clientIp,
        nowMs,
      })) as TotpCommit;
      if (committed.status !== "ok") {
        throw failure();
      }
      return authCtx.json({ ok: true });
    } catch (error) {
      if (error instanceof APIError) {
        throw error;
      }
      throw failure();
    }
  });
}

async function verifyOperatorPassword(
  authCtx: {
    context: {
      password: { hash: (password: string) => Promise<string>; verify: (data: { password: string; hash: string }) => Promise<boolean> };
      internalAdapter: {
        findUserByEmail: (email: string, options?: { includeAccounts: boolean }) => Promise<{ user: AuthUser; accounts: CredentialAccount[] } | null>;
        createUser: (user: { email: string; name: string; emailVerified: boolean }, source: typeof INTERNAL_PROVISIONING_SOURCE) => Promise<AuthUser>;
        linkAccount: (account: { userId: string; providerId: string; accountId: string; password: string }) => Promise<unknown>;
      };
    };
  },
  material: Material,
  attempt: { email: string; password: string; setupCode?: string },
) {
  if (material.kind === "absent" || !material.email) {
    await authCtx.context.password.hash(attempt.password);
    return { ok: false as const, user: null, userId: null };
  }
  const existing = await authCtx.context.internalAdapter.findUserByEmail(material.email, { includeAccounts: true });
  if (existing) {
    const credential = existing.accounts.find((account) => account.providerId === "credential");
    const hash = credential?.password;
    if (!hash) {
      await authCtx.context.password.hash(attempt.password);
      return { ok: false as const, user: null, userId: null };
    }
    const ok = await authCtx.context.password.verify({ hash, password: attempt.password });
    return ok
      ? { ok: true as const, user: existing.user, userId: existing.user.id }
      : { ok: false as const, user: null, userId: null };
  }
  if (material.kind !== "setup") {
    await authCtx.context.password.hash(attempt.password);
    return { ok: false as const, user: null, userId: null };
  }
  if (material.setupCodeHash) {
    const codeOk = Boolean(attempt.setupCode && (await verifyPassword(material.setupCodeHash, attempt.setupCode)));
    if (!codeOk || !acceptablePassword(attempt.password, material.email)) {
      return { ok: false as const, user: null, userId: null };
    }
  } else if (!acceptablePassword(attempt.password, material.email)) {
    return { ok: false as const, user: null, userId: null };
  }
  const created = await authCtx.context.internalAdapter.createUser({
    email: material.email,
    name: material.displayName || material.email,
    emailVerified: false,
  }, INTERNAL_PROVISIONING_SOURCE);
  const passwordHash = await authCtx.context.password.hash(attempt.password);
  await authCtx.context.internalAdapter.linkAccount({
    userId: created.id,
    providerId: "credential",
    accountId: created.id,
    password: passwordHash,
  });
  return { ok: true as const, user: created, userId: created.id };
}
