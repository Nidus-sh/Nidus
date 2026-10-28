import { expo } from "@better-auth/expo";
import { createClient, type GenericCtx } from "@convex-dev/better-auth";
import { convex } from "@convex-dev/better-auth/plugins";
import {
  DEFAULT_APEX_DOMAIN,
  MOBILE_SCHEME,
  PRODUCT_NAME,
  authAllowedHosts,
  authCookieDomain,
  canonicalApex,
  deploymentTrustedOrigins,
} from "@itam/shared";
import { APIError, createAuthMiddleware } from "better-auth/api";
import { betterAuth, type BetterAuthOptions } from "better-auth/minimal";
import { components, internal } from "./_generated/api";
import type { DataModel } from "./_generated/dataModel";
import type { MutationCtx, QueryCtx } from "./_generated/server";
import authConfig from "./auth.config";
import {
  DEFAULT_ENTRA_AUTHORITY,
  DEFAULT_ENTRA_SCOPES,
  INVALID_ENTRA_SETTINGS_MESSAGE,
  loadEntraAuthMaterial,
  loadEntraAuthMaterialForCompany,
  readEnvMicrosoftConfig,
  readSiteUrl,
} from "./lib/entraSettings";
import { currentCompanySlug } from "./lib/companyRequest";
import { localDevBypassEnabled } from "./lib/localDevBypass";
import { operatorPasskeyPlugin } from "./lib/operatorPasskeyPlugin";
import { operatorSignInPlugin } from "./lib/operatorSignInPlugin";
import { companySignInPlugin } from "./lib/companySignInPlugin";
import { ownerRecoveryPlugin } from "./lib/ownerRecoveryPlugin";
import { blockOperatorPasswordRoute } from "./lib/operatorRoute";
import {
  clearPlatformTotp,
  emailCredentialRejection,
  isEmailSignInPath,
  platformEmailAuthConfigured,
} from "./lib/platformAuth";

export const authComponent = createClient<DataModel>(components.betterAuth);

const PLACEHOLDER_TENANT = "00000000-0000-0000-0000-000000000000";
const PLACEHOLDER_CLIENT = "unconfigured";
const PLACEHOLDER_SECRET = "itam-static-registration-placeholder-secret";

/**
 * `@convex-dev/better-auth` 0.12 calls `createAuth` synchronously, including
 * `createAuth({})` while registering HTTP routes. Microsoft credentials are
 * loaded inside the provider factory, which Better Auth awaits per request.
 * A saved `integrationConfigs` entra row wins. Environment Microsoft
 * variables are only the bootstrap path when that row does not exist.
 */
function isStaticRegistration(ctx: GenericCtx<DataModel>) {
  return ctx == null || typeof ctx !== "object" || (!("db" in ctx) && !("runQuery" in ctx));
}

function readDeploymentConfig(allowPlaceholder: boolean) {
  const siteUrl = readSiteUrl();
  const secret = process.env.BETTER_AUTH_SECRET?.trim() ?? "";
  if (siteUrl && secret) {
    return { siteUrl, secret };
  }
  if (!allowPlaceholder) {
    throw new Error(
      "SITE_URL and BETTER_AUTH_SECRET must be set on the Convex deployment.",
    );
  }
  return {
    siteUrl: siteUrl ?? "http://127.0.0.1:43123",
    secret: secret || PLACEHOLDER_SECRET,
  };
}

function microsoftOptions(config: {
  clientId: string;
  clientSecret: string;
  tenantId: string;
  authority: string;
  scopes: string[];
}) {
  return {
    clientId: config.clientId,
    clientSecret: config.clientSecret,
    tenantId: config.tenantId,
    authority: config.authority,
    disableDefaultScope: true as const,
    prompt: "select_account" as const,
    scope: config.scopes,
    mapProfileToUser: (profile: { name?: unknown }) => ({
      name:
        typeof profile.name === "string" && profile.name.trim()
          ? profile.name.trim()
          : "Entra user",
    }),
  };
}

function placeholderMicrosoftOptions() {
  return microsoftOptions({
    clientId: PLACEHOLDER_CLIENT,
    clientSecret: PLACEHOLDER_CLIENT,
    tenantId: PLACEHOLDER_TENANT,
    authority: DEFAULT_ENTRA_AUTHORITY,
    scopes: [...DEFAULT_ENTRA_SCOPES],
  });
}

function missingMicrosoftOptions(allowPlaceholder: boolean) {
  if (allowPlaceholder) {
    return placeholderMicrosoftOptions();
  }
  throw new Error(
    "Microsoft Entra tenant, client id, and client secret must be saved in Administration → Entra. MICROSOFT_TENANT_ID, MICROSOFT_CLIENT_ID, and MICROSOFT_CLIENT_SECRET are only used until an admin saves those settings.",
  );
}

function optionsFromMaterial(
  material: Awaited<ReturnType<typeof loadEntraAuthMaterial>>,
  allowPlaceholder: boolean,
) {
  if (material.status === "ready") {
    return microsoftOptions(material.config);
  }
  // Better Auth initializes every social provider while handling email
  // sign-in. The localhost preview must still start when Microsoft is unset.
  if (localDevBypassEnabled()) {
    return placeholderMicrosoftOptions();
  }
  if (material.status === "invalid") {
    throw new Error(INVALID_ENTRA_SETTINGS_MESSAGE);
  }
  return missingMicrosoftOptions(allowPlaceholder);
}

export async function loadMicrosoftProviderOptions(
  ctx: GenericCtx<DataModel>,
  allowPlaceholder = isStaticRegistration(ctx),
  slug = currentCompanySlug(),
) {
  if (ctx != null && typeof ctx === "object" && "db" in ctx) {
    const material = slug
      ? await loadEntraAuthMaterialForCompany(ctx as QueryCtx | MutationCtx, slug)
      : await loadEntraAuthMaterial(ctx as QueryCtx | MutationCtx);
    return optionsFromMaterial(material, allowPlaceholder);
  }
  if (ctx != null && typeof ctx === "object" && "runQuery" in ctx) {
    try {
      const stored = await ctx.runQuery(
        internal.entraConfig.readRuntime,
        slug ? { slug } : {},
      );
      if (!stored) {
        return localDevBypassEnabled()
          ? placeholderMicrosoftOptions()
          : missingMicrosoftOptions(allowPlaceholder);
      }
      return microsoftOptions(stored);
    } catch (error) {
      if (localDevBypassEnabled()) {
        return placeholderMicrosoftOptions();
      }
      throw error;
    }
  }
  const env = readEnvMicrosoftConfig();
  if (env) {
    return microsoftOptions(env);
  }
  return missingMicrosoftOptions(allowPlaceholder);
}

function siteUrlIsLoopback(siteUrl: string) {
  try {
    const host = new URL(siteUrl).hostname.toLowerCase();
    return host === "localhost" || host === "127.0.0.1" || host === "[::1]" || host.endsWith(".localhost");
  } catch {
    return false;
  }
}

function staticTrustedOrigins(url: string) {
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

async function apexForTrustedOrigins(ctx: GenericCtx<DataModel>) {
  const fromEnv = process.env.ITAM_APEX_DOMAIN?.trim().toLowerCase().replace(/\.$/, "");
  if (ctx && typeof ctx === "object" && "runQuery" in ctx && typeof ctx.runQuery === "function") {
    try {
      const loaded = await ctx.runQuery(internal.platform.apexDomain, {});
      if (loaded.apexDomain) {
        return loaded.apexDomain;
      }
    } catch {
      // Email and Entra sign-in still proceed with the env apex.
    }
  }
  return canonicalApex(fromEnv || "") || DEFAULT_APEX_DOMAIN;
}

export const createAuth = (ctx: GenericCtx<DataModel>) => {
  const allowPlaceholder = isStaticRegistration(ctx);
  const { siteUrl: url, secret } = readDeploymentConfig(allowPlaceholder);

  const apex = canonicalApex(process.env.ITAM_APEX_DOMAIN?.trim() || "") || DEFAULT_APEX_DOMAIN;
  const cookieDomain = siteUrlIsLoopback(url) ? undefined : authCookieDomain(apex);

  return betterAuth({
    appName: PRODUCT_NAME,
    baseURL: {
      allowedHosts: authAllowedHosts(apex),
      fallback: url,
      protocol: "auto",
    },
    secret,
    trustedOrigins: async () => {
      const resolved = await apexForTrustedOrigins(ctx);
      return [...staticTrustedOrigins(url), ...deploymentTrustedOrigins(resolved)];
    },
    ...(cookieDomain
      ? { advanced: { crossSubDomainCookies: { enabled: true, domain: cookieDomain } } }
      : {}),
    database: authComponent.adapter(ctx),
    emailAndPassword: {
      enabled: localDevBypassEnabled() || platformEmailAuthConfigured(),
      requireEmailVerification: false,
    },
    hooks: {
      before: createAuthMiddleware(async (authCtx) => {
        const path = authCtx.path ?? "";
        const email =
          authCtx.body && typeof authCtx.body === "object" && "email" in authCtx.body
            ? authCtx.body.email
            : undefined;
        const rejection = await emailCredentialRejection(ctx, path, email);
        if (rejection) {
          throw APIError.from("BAD_REQUEST", {
            code: "EMAIL_SIGN_IN_NOT_ALLOWED",
            message: rejection,
          });
        }
        const operatorBlock = await blockOperatorPasswordRoute(ctx, path, email);
        if (operatorBlock) {
          throw APIError.from("UNAUTHORIZED", {
            code: "OPERATOR_SIGN_IN_FAILED",
            message: operatorBlock,
          });
        }
        if (isEmailSignInPath(path)) {
          await clearPlatformTotp(ctx, email);
        }
      }),
    },
    socialProviders: {
      microsoft: () => loadMicrosoftProviderOptions(ctx, allowPlaceholder),
    },
    plugins: [
      expo(),
      convex({ authConfig }),
      operatorPasskeyPlugin(ctx),
      operatorSignInPlugin(ctx),
      // Company email/password sign-in (company-scoped credentials, Better Auth session).
      companySignInPlugin(ctx),
      // Owner break-glass. Does not enable emailAndPassword for company users.
      ownerRecoveryPlugin(ctx),
    ],
  } satisfies BetterAuthOptions);
};
