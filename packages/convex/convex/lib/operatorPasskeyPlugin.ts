import { APIError, createAuthEndpoint } from "better-auth/api";
import { setSessionCookie } from "better-auth/cookies";
import { internal } from "../_generated/api";
import type { DataModel } from "../_generated/dataModel";
import type { GenericCtx } from "@convex-dev/better-auth";

const MAX_FIELD = 12_000;

type ConsumeResult = { betterAuthUserId: string; email: string };

type PasskeyCaller = {
  runMutation: (ref: unknown, args: unknown) => Promise<unknown>;
};

function passkeyCaller(ctx: GenericCtx<DataModel>) {
  if (!ctx || typeof ctx !== "object" || !("runMutation" in ctx) || typeof ctx.runMutation !== "function") {
    return null;
  }
  return ctx as unknown as PasskeyCaller;
}

function passkeyFailure(status: "BAD_REQUEST" | "UNAUTHORIZED") {
  return APIError.from(status, { code: "PASSKEY_SIGN_IN_FAILED", message: "Passkey sign-in failed." });
}

function field(body: Record<string, unknown>, key: string) {
  const value = body[key];
  if (typeof value !== "string" || value.length === 0 || value.length > MAX_FIELD) {
    return null;
  }
  return value;
}

/**
 * Exchanges a verified operator passkey assertion for a Better Auth session.
 * Credential storage stays on `platformPasskeys`, not the Convex auth component.
 */
export function operatorPasskeyPlugin(ctx: GenericCtx<DataModel>) {
  return {
    id: "operator-passkey",
    endpoints: {
      verifyOperatorPasskey: createAuthEndpoint(
        "/operator-passkey/verify",
        { method: "POST" },
        async (authCtx) => {
          const caller = passkeyCaller(ctx);
          if (!caller) {
            throw passkeyFailure("BAD_REQUEST");
          }
          const body =
            authCtx.body && typeof authCtx.body === "object"
              ? (authCtx.body as Record<string, unknown>)
              : null;
          const credentialId = body ? field(body, "credentialId") : null;
          const clientDataJSON = body ? field(body, "clientDataJSON") : null;
          const authenticatorData = body ? field(body, "authenticatorData") : null;
          const signature = body ? field(body, "signature") : null;
          if (!credentialId || !clientDataJSON || !authenticatorData || !signature) {
            throw passkeyFailure("BAD_REQUEST");
          }
          let verified: ConsumeResult;
          try {
            verified = (await caller.runMutation(internal.platform.consumePasskeyAssertion, {
              credentialId,
              clientDataJSON,
              authenticatorData,
              signature,
            })) as ConsumeResult;
          } catch {
            throw passkeyFailure("UNAUTHORIZED");
          }
          const user = await authCtx.context.internalAdapter.findUserById(verified.betterAuthUserId);
          if (!user || user.email.toLowerCase() !== verified.email) {
            throw passkeyFailure("UNAUTHORIZED");
          }
          const session = await authCtx.context.internalAdapter.createSession(user.id);
          if (!session) {
            throw passkeyFailure("UNAUTHORIZED");
          }
          // The passkey unlocks the console only on this new session.
          const recorded = (await caller.runMutation(internal.platform.recordPasskeySession, {
            betterAuthUserId: user.id,
            sessionId: session.id,
          })) as { recorded: boolean };
          if (!recorded.recorded) {
            throw passkeyFailure("UNAUTHORIZED");
          }
          await setSessionCookie(authCtx, { session, user });
          return authCtx.json({ ok: true });
        },
      ),
    },
  };
}
