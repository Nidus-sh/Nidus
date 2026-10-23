import { expo } from "@better-auth/expo";
import { createClient, type GenericCtx } from "@convex-dev/better-auth";
import { convex } from "@convex-dev/better-auth/plugins";
import { MOBILE_SCHEME } from "@itam/shared";
import { betterAuth, type BetterAuthOptions } from "better-auth/minimal";
import { components } from "./_generated/api";
import authConfig from "./auth.config";
import type { DataModel } from "./_generated/dataModel";

export const authComponent = createClient<DataModel>(components.betterAuth);

const TENANT_GUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * `@convex-dev/better-auth` calls `createAuth({})` while registering HTTP
 * routes, before any request exists. That static call only needs a base path.
 * Real requests still fail closed when the deployment env is missing.
 */
function isStaticRegistration(ctx: GenericCtx<DataModel>) {
  return ctx == null || typeof ctx !== "object" || !("runQuery" in ctx);
}

function normalizeSiteUrl(value: string) {
  return value.endsWith("/") ? value.slice(0, -1) : value;
}

function readAuthConfig(allowPlaceholder: boolean) {
  const siteUrl = process.env.SITE_URL?.trim() ?? "";
  const tenantId = process.env.MICROSOFT_TENANT_ID?.trim() ?? "";
  const clientId = process.env.MICROSOFT_CLIENT_ID?.trim() ?? "";
  const clientSecret = process.env.MICROSOFT_CLIENT_SECRET?.trim() ?? "";
  const secret = process.env.BETTER_AUTH_SECRET?.trim() ?? "";
  const blocked = new Set(["", "common", "organizations", "consumers"]);
  const tenantOk = !blocked.has(tenantId.toLowerCase()) && TENANT_GUID.test(tenantId);
  const siteOk = siteUrl.startsWith("http://") || siteUrl.startsWith("https://");
  if (siteOk && tenantOk && clientId && clientSecret && secret) {
    return {
      siteUrl: normalizeSiteUrl(siteUrl),
      tenantId,
      clientId,
      clientSecret,
      secret,
    };
  }
  if (!allowPlaceholder) {
    throw new Error(
      "SITE_URL, BETTER_AUTH_SECRET, MICROSOFT_TENANT_ID (organization GUID only), MICROSOFT_CLIENT_ID, and MICROSOFT_CLIENT_SECRET must be set on the Convex deployment.",
    );
  }
  return {
    siteUrl: siteOk ? normalizeSiteUrl(siteUrl) : "http://127.0.0.1:43123",
    tenantId: tenantOk ? tenantId : "00000000-0000-0000-0000-000000000000",
    clientId: clientId || "unconfigured",
    clientSecret: clientSecret || "unconfigured",
    secret: secret || "itam-static-registration-placeholder-secret",
  };
}

function trustedOrigins(url: string) {
  const origins = [url, `${MOBILE_SCHEME}://`, `${MOBILE_SCHEME}://*`];
  const localSite = url.includes("localhost") || url.includes("127.0.0.1");
  const trustExpoDev =
    process.env.ITAM_TRUST_EXPO_DEV === "true" ||
    (process.env.ITAM_TRUST_EXPO_DEV !== "false" && localSite);
  if (trustExpoDev) {
    origins.push("exp://", "exp://**");
  }
  return origins;
}

export const createAuth = (ctx: GenericCtx<DataModel>) => {
  const { siteUrl: url, tenantId, clientId, clientSecret, secret } = readAuthConfig(
    isStaticRegistration(ctx),
  );

  return betterAuth({
    appName: "ITAM",
    baseURL: url,
    secret,
    trustedOrigins: trustedOrigins(url),
    database: authComponent.adapter(ctx),
    emailAndPassword: {
      enabled: false,
    },
    socialProviders: {
      microsoft: {
        clientId,
        clientSecret,
        tenantId,
        authority: "https://login.microsoftonline.com",
        prompt: "select_account",
        scope: [
          "openid",
          "profile",
          "email",
          "offline_access",
          "User.Read",
          "GroupMember.Read.All",
        ],
        mapProfileToUser: (profile) => ({
          name:
            typeof profile.name === "string" && profile.name.trim()
              ? profile.name.trim()
              : "Entra user",
        }),
      },
    },
    plugins: [expo(), convex({ authConfig })],
  } satisfies BetterAuthOptions);
};
