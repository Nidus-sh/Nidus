import { createClient, type GenericCtx } from "@convex-dev/better-auth";
import { convex } from "@convex-dev/better-auth/plugins";
import {
  DEFAULT_APEX_DOMAIN,
  PRODUCT_NAME,
  authAllowedHosts,
  authCookieDomain,
  canonicalApex,
  deploymentTrustedOrigins,
  parseExtraTrustedOrigins,
} from "@itam/shared";
import { APIError, createAuthMiddleware } from "better-auth/api";
import { betterAuth, type BetterAuthOptions } from "better-auth/minimal";
import { bearer } from "better-auth/plugins/bearer";
import { api, components, internal } from "./_generated/api";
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
import { ssoAddonEnabled } from "./lib/sso";
import { localDevBypassEnabled } from "./lib/localDevBypass";
import { operatorPasskeyPlugin } from "./lib/operatorPasskeyPlugin";
import { operatorSignInPlugin } from "./lib/operatorSignInPlugin";
import { companySignInPlugin } from "./lib/companySignInPlugin";
import { demoSignInPlugin } from "./lib/demoSignInPlugin";
import { signupPlugin } from "./lib/signupPlugin";
import { ownerRecoveryPlugin } from "./lib/ownerRecoveryPlugin";
import { emailLinksPlugin } from "./lib/emailLinksPlugin";
import { mobileAuthPlugin } from "./lib/mobileAuthPlugin";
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

/** Inert provider values: Better Auth can build its context, but no real
 * tenant/client exists, so Microsoft can never complete a sign-in with them.
 * The auth hook also rejects Microsoft attempts explicitly (fail closed). */
export function isPlaceholderMicrosoftOptions(options: {
  clientId: string;
  tenantId: string;
}) {
  return options.clientId === PLACEHOLDER_CLIENT && options.tenantId === PLACEHOLDER_TENANT;
}

function optionsFromMaterial(
  material: Awaited<ReturnType<typeof loadEntraAuthMaterial>>,
) {
  if (material.status === "ready") {
    return microsoftOptions(material.config);
  }
  if (localDevBypassEnabled()) {
    return placeholderMicrosoftOptions();
  }
  if (material.status === "invalid") {
    throw new Error(INVALID_ENTRA_SETTINGS_MESSAGE);
  }
  // Missing Entra (no saved settings, no bootstrap env) must not break
  // unrelated auth: Better Auth resolves every social provider on every
  // request, so throwing here would 500 email/operator/passkey routes too.
  return placeholderMicrosoftOptions();
}

/** True when Microsoft must be inert for this request's company. */
async function microsoftDisabledForCompany(
  ctx: QueryCtx | MutationCtx,
  slug: string | null,
) {
  if (slug) {
    const company = await ctx.db
      .query("tenants")
      .withIndex("by_slug", (q) => q.eq("slug", slug.trim().toLowerCase()))
      .unique();
    if (!company || company.status !== "active") {
      return true;
    }
    return !ssoAddonEnabled(company);
  }
  // No company slug (e.g. operator context): if the newest saved Entra row
  // belongs to a company without the SSO add-on, Microsoft stays inert.
  // Env bootstrap config has no such row and is left alone.
  const rows = await ctx.db
    .query("integrationConfigs")
    .withIndex("by_provider", (q) => q.eq("provider", "entra"))
    .take(5);
  rows.sort((left, right) => right.updatedAt - left.updatedAt);
  const row = rows[0];
  if (!row) {
    return false;
  }
  const company = await ctx.db.get(row.tenantId);
  return company ? !ssoAddonEnabled(company) : false;
}

async function microsoftDisabledViaRunQuery(
  ctx: { runQuery: unknown },
  slug: string | null,
) {
  if (!slug || typeof ctx.runQuery !== "function") {
    return false;
  }
  try {
    const result: unknown = await (
      ctx.runQuery as (ref: unknown, args: unknown) => Promise<unknown>
    )(api.companyUsers.signInOptions, { slug });
    if (
      result &&
      typeof result === "object" &&
      typeof (result as { microsoftEnabled?: unknown }).microsoftEnabled === "boolean"
    ) {
      return !(result as { microsoftEnabled: boolean }).microsoftEnabled;
    }
  } catch {
    // Fall through to the stored runtime config.
  }
  return false;
}

export async function loadMicrosoftProviderOptions(
  ctx: GenericCtx<DataModel>,
  // Kept for call-site compatibility; missing Entra no longer throws at
  // request time regardless of this flag. Static registration also uses it
  // for SITE_URL / BETTER_AUTH_SECRET in readDeploymentConfig.
  _allowPlaceholder = isStaticRegistration(ctx),
  slug = currentCompanySlug(),
) {
  void _allowPlaceholder;
  if (ctx != null && typeof ctx === "object" && "db" in ctx) {
    const reader = ctx as QueryCtx | MutationCtx;
    if (await microsoftDisabledForCompany(reader, slug)) {
      return placeholderMicrosoftOptions();
    }
    const material = slug
      ? await loadEntraAuthMaterialForCompany(reader, slug)
      : await loadEntraAuthMaterial(reader);
    return optionsFromMaterial(material);
  }
  if (ctx != null && typeof ctx === "object" && "runQuery" in ctx) {
    if (await microsoftDisabledViaRunQuery(ctx as { runQuery: unknown }, slug)) {
      return placeholderMicrosoftOptions();
    }
    try {
      const stored = await ctx.runQuery(
        internal.entraConfig.readRuntime,
        slug ? { slug } : {},
      );
      if (!stored) {
        return placeholderMicrosoftOptions();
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
  return placeholderMicrosoftOptions();
}

function isMicrosoftSignInAttempt(path: string, body: unknown) {
  const normalized = path.split("?")[0]?.replace(/\/$/, "") ?? "";
  if (normalized === "/callback/microsoft" || normalized.startsWith("/callback/microsoft/")) {
    return true;
  }
  if (normalized === "/sign-in/social" || normalized === "/sign-in/microsoft") {
    if (!body || typeof body !== "object") {
      return normalized === "/sign-in/microsoft";
    }
    const provider = (body as { provider?: unknown }).provider;
    return provider === undefined || provider === "microsoft";
  }
  return false;
}

function siteUrlIsLoopback(siteUrl: string) {
  try {
    const host = new URL(siteUrl).hostname.toLowerCase();
    return host === "localhost" || host === "127.0.0.1" || host === "[::1]" || host.endsWith(".localhost");
  } catch {
    return false;
  }
}

/**
 * The site URL, plus `ITAM_EXTRA_TRUSTED_ORIGINS` (such as the PR preview
 * Worker) only while the site URL is loopback, which is dev. Production's site
 * URL is public, so the setting can never widen production sign-in.
 */
export function staticTrustedOrigins(url: string) {
  return siteUrlIsLoopback(url) ? [url, ...parseExtraTrustedOrigins(process.env.ITAM_EXTRA_TRUSTED_ORIGINS)] : [url];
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
      // Operators are created by platform.bootstrap or an invite and set their
      // password through /operator/sign-in. Only the localhost preview admin
      // uses Better Auth's own sign-up.
      disableSignUp: !localDevBypassEnabled(),
    },
    hooks: {
      before: createAuthMiddleware(async (authCtx) => {
        const path = authCtx.path ?? "";
        // Fail closed: a Microsoft attempt with only the inert placeholder
        // (unconfigured, or no SSO add-on) is rejected here, never sent to
        // Microsoft with placeholder credentials and never creates a session.
        // Unrelated routes skip this check so they keep working.
        if (isMicrosoftSignInAttempt(path, authCtx.body)) {
          const options = await loadMicrosoftProviderOptions(ctx, allowPlaceholder);
          if (isPlaceholderMicrosoftOptions(options)) {
            throw APIError.from("BAD_REQUEST", {
              code: "MICROSOFT_NOT_CONFIGURED",
              message: "Microsoft sign-in is not configured for this company.",
            });
          }
        }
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
      convex({ authConfig }),
      operatorPasskeyPlugin(ctx),
      operatorSignInPlugin(ctx),
      // Company email/password sign-in (company-scoped credentials, Better Auth session).
      companySignInPlugin(ctx),
      // The public demo company (demo.ts): one shared Manager, no credentials.
      demoSignInPlugin(ctx),
      // Self-service company signup (signup.ts): request a link, then confirm and sign in.
      signupPlugin(ctx),
      // Owner break-glass. Does not enable emailAndPassword for company users.
      ownerRecoveryPlugin(ctx),
      // Forgot password + reset / invite links (company users and operators).
      emailLinksPlugin(ctx),
      // Native iOS: `Authorization: Bearer <session token>` instead of a cookie,
      // and the Microsoft sign-in handoff to the app (lib/mobileAuthPlugin.ts).
      bearer({ requireSignature: false }),
      mobileAuthPlugin(),
    ],
  } satisfies BetterAuthOptions);
};
