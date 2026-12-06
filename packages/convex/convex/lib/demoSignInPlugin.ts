import type { GenericCtx } from "@convex-dev/better-auth";
import { APIError, createAuthEndpoint } from "better-auth/api";
import { setSessionCookie } from "better-auth/cookies";
import { internal } from "../_generated/api";
import type { DataModel } from "../_generated/dataModel";
import { clientIpFromRequest } from "./clientIp";
import { INTERNAL_PROVISIONING_SOURCE } from "./internalProvisioning";

type Caller = {
  runMutation: (ref: unknown, args: unknown) => Promise<unknown>;
};
function caller(ctx: GenericCtx<DataModel>): Caller | null {
  if (!ctx || typeof ctx !== "object" || !("runMutation" in ctx) || typeof ctx.runMutation !== "function") return null;
  return ctx as unknown as Caller;
}

type Material =
  | { status: "ok"; userId: string; betterAuthUserId: string; displayName: string }
  | { status: "unavailable" | "limited"; message: string };

/**
 * `POST /api/auth/demo/sign-in`: signs the caller in as the public demo
 * company's shared user (demo.ts). No credentials: the demo user holds only
 * the Manager role and the company is rebuilt every night. The company is
 * always the demo, whatever host or `x-itam-company` the request names.
 */
export function demoSignInPlugin(ctx: GenericCtx<DataModel>) {
  return {
    id: "demo-sign-in",
    endpoints: {
      signInDemo: createAuthEndpoint("/demo/sign-in", { method: "POST" }, async (authCtx) => {
        const bridge = caller(ctx);
        if (!bridge) throw APIError.from("SERVICE_UNAVAILABLE", { code: "DEMO_UNAVAILABLE", message: "The demo is not available." });
        const clientIp = (await clientIpFromRequest(authCtx.request)) ?? undefined;
        const material = (await bridge.runMutation(internal.demo.signInMaterial, clientIp ? { clientIp } : {})) as Material;
        if (material.status === "limited") {
          throw APIError.from("TOO_MANY_REQUESTS", { code: "DEMO_LIMITED", message: material.message });
        }
        if (material.status !== "ok") {
          throw APIError.from("SERVICE_UNAVAILABLE", { code: "DEMO_UNAVAILABLE", message: material.message });
        }
        let user = null as null | { id: string };
        if (!material.betterAuthUserId.startsWith("pending:")) {
          user = await authCtx.context.internalAdapter.findUserById(material.betterAuthUserId).catch(() => null);
        }
        if (!user) {
          // Same synthetic address as company sign-in, so the user row is unique per Nidus user.
          const synthetic = `${material.userId}@company-users.nidus.local`;
          const found = await authCtx.context.internalAdapter.findUserByEmail(synthetic).catch(() => null);
          user = found
            ? (found.user as { id: string })
            : await authCtx.context.internalAdapter.createUser({ email: synthetic, name: material.displayName, emailVerified: false }, INTERNAL_PROVISIONING_SOURCE);
          if (user.id !== material.betterAuthUserId) {
            await bridge.runMutation(internal.companyUsers.bindBetterAuthUser, { userId: material.userId, betterAuthUserId: user.id });
          }
        }
        const fullUser = await authCtx.context.internalAdapter.findUserById(user.id);
        if (!fullUser) throw APIError.from("SERVICE_UNAVAILABLE", { code: "DEMO_UNAVAILABLE", message: "The demo is not available." });
        const session = await authCtx.context.internalAdapter.createSession(fullUser.id);
        if (!session) throw APIError.from("SERVICE_UNAVAILABLE", { code: "DEMO_UNAVAILABLE", message: "The demo is not available." });
        await setSessionCookie(authCtx, { session, user: fullUser });
        return authCtx.json({ ok: true });
      }),
    },
  };
}
