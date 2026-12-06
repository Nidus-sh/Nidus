import type { GenericCtx } from "@convex-dev/better-auth";
import { parseSignupPlan } from "@itam/shared";
import { APIError, createAuthEndpoint } from "better-auth/api";
import { setSessionCookie } from "better-auth/cookies";
import { internal } from "../_generated/api";
import type { DataModel } from "../_generated/dataModel";
import type { ConfirmResult } from "../signup";
import { clientIpFromRequest } from "./clientIp";
import { hashEmailToken, plausibleToken } from "./email/tokens";
import { hashPassword } from "./password";
import { companyPasswordProblem } from "./tempPassword";
import { INTERNAL_PROVISIONING_SOURCE } from "./internalProvisioning";

type Caller = { runMutation: (ref: unknown, args: unknown) => Promise<unknown> };
function caller(ctx: GenericCtx<DataModel>): Caller | null {
  if (!ctx || typeof ctx !== "object" || !("runMutation" in ctx) || typeof ctx.runMutation !== "function") return null;
  return ctx as unknown as Caller;
}

function text(body: unknown, key: string, max: number) {
  if (!body || typeof body !== "object") return "";
  const value = (body as Record<string, unknown>)[key];
  return typeof value === "string" && value.length <= max ? value : "";
}

function problem(code: string, message: string, field?: string) {
  return APIError.from("BAD_REQUEST", { code, message, ...(field ? { field } : {}) } as { code: string; message: string });
}

type RequestResult =
  | { status: "sent"; email: string }
  | { status: "limited"; message: string; retryAt: number }
  | { status: "invalid"; field: string; message: string };

/**
 * Self-service signup (signup.ts), as Better Auth endpoints so the password
 * stays in this HTTP body (Convex functions get only its hash), the client
 * IP comes from the web Worker's signed header, and confirming can set the
 * session cookie.
 *
 * - `POST /api/auth/signup/request`: name, slug, ownerName, email, password,
 *   plan, and `client: "ios"` from the app. Emails a confirmation link;
 *   creates nothing yet.
 * - `POST /api/auth/signup/confirm`: token. Creates the company and signs
 *   the owner in: a cookie for the web, and the bearer plugin's
 *   `set-auth-token` header for the iOS app.
 */
export function signupPlugin(ctx: GenericCtx<DataModel>) {
  return {
    id: "company-signup",
    endpoints: {
      requestSignup: createAuthEndpoint("/signup/request", { method: "POST" }, async (authCtx) => {
        const bridge = caller(ctx);
        if (!bridge) throw APIError.from("SERVICE_UNAVAILABLE", { code: "SIGNUP_UNAVAILABLE", message: "Signup is not available right now." });
        const body = authCtx.body as unknown;
        const email = text(body, "email", 120).trim().toLowerCase();
        const password = text(body, "password", 256);
        const plan = parseSignupPlan(body && typeof body === "object" ? (body as Record<string, unknown>).plan : null);
        if (!plan) throw problem("SIGNUP_INVALID", "Choose how you want to start.", "plan");
        const passwordProblem = companyPasswordProblem(password, email);
        if (passwordProblem) throw problem("SIGNUP_INVALID", passwordProblem, "password");
        const clientIp = (await clientIpFromRequest(authCtx.request)) ?? undefined;
        const client = text(body, "client", 8) === "ios" ? ("ios" as const) : undefined;
        const result = (await bridge.runMutation(internal.signup.request, {
          name: text(body, "name", 200),
          slug: text(body, "slug", 80),
          ownerName: text(body, "ownerName", 200),
          email,
          passwordHash: await hashPassword(password),
          plan,
          ...(clientIp ? { clientIp } : {}),
          ...(client ? { client } : {}),
        })) as RequestResult;
        if (result.status === "limited") {
          throw APIError.from("TOO_MANY_REQUESTS", { code: "SIGNUP_LIMITED", message: result.message });
        }
        if (result.status === "invalid") throw problem("SIGNUP_INVALID", result.message, result.field);
        return authCtx.json({ ok: true, email: result.email });
      }),
      confirmSignup: createAuthEndpoint("/signup/confirm", { method: "POST" }, async (authCtx) => {
        const bridge = caller(ctx);
        if (!bridge) throw APIError.from("SERVICE_UNAVAILABLE", { code: "SIGNUP_UNAVAILABLE", message: "Signup is not available right now." });
        const token = text(authCtx.body, "token", 128);
        if (!plausibleToken(token)) throw problem("SIGNUP_LINK_INVALID", "That link is not valid. Start again to get a new one.");
        const result = (await bridge.runMutation(internal.signup.confirm, { tokenHash: await hashEmailToken(token) })) as ConfirmResult;
        if (result.status === "used") {
          // Already confirmed (a second click): the owner signs in normally.
          return authCtx.json({ ok: false, status: "used", slug: result.slug });
        }
        if (result.status !== "ok") throw problem(`SIGNUP_${result.status.toUpperCase()}`, result.message);

        // Same synthetic Better Auth address as company sign-in, so the user row is unique per Nidus user.
        const synthetic = `${result.userId}@company-users.nidus.local`;
        const found = await authCtx.context.internalAdapter.findUserByEmail(synthetic).catch(() => null);
        const user = found
          ? (found.user as { id: string })
          : await authCtx.context.internalAdapter.createUser({ email: synthetic, name: result.displayName, emailVerified: false }, INTERNAL_PROVISIONING_SOURCE);
        if (user.id !== result.betterAuthUserId) {
          await bridge.runMutation(internal.companyUsers.bindBetterAuthUser, { userId: result.userId, betterAuthUserId: user.id });
        }
        const fullUser = await authCtx.context.internalAdapter.findUserById(user.id);
        const session = fullUser ? await authCtx.context.internalAdapter.createSession(fullUser.id) : null;
        if (!fullUser || !session) {
          // The company exists; the owner can still sign in with their password.
          return authCtx.json({ ok: false, status: "used", slug: result.slug });
        }
        await setSessionCookie(authCtx, { session, user: fullUser });
        return authCtx.json({ ok: true, slug: result.slug, landing: result.landing, plan: result.plan });
      }),
    },
  };
}
