import { APIError, createAuthEndpoint, getSessionFromCtx } from "better-auth/api";
import { generateRandomString } from "better-auth/crypto";
import {
  MOBILE_HANDOFF_PREFIX,
  MOBILE_HANDOFF_TTL_MS,
  appCallbackUrl,
  isChallenge,
  isHandoffCode,
  isVerifier,
  mobileCompanySlug,
  startPage,
  verifierMatches,
} from "./mobileAuth";

function exchangeFailure() {
  return APIError.from("UNAUTHORIZED", {
    code: "MOBILE_SSO_EXCHANGE_FAILED",
    message: "Sign-in expired. Start again.",
  });
}

function field(body: unknown, key: string) {
  if (!body || typeof body !== "object") return null;
  const value = (body as Record<string, unknown>)[key];
  return typeof value === "string" ? value : null;
}

/**
 * Native iOS Microsoft sign-in (ASWebAuthenticationSession).
 *
 * 1. `GET /mobile/sso/start?company=&challenge=` serves a page that starts the
 *    normal Microsoft sign-in from the browser sheet.
 * 2. Better Auth's Microsoft callback creates the session as usual (same
 *    company rules, first-sign-in hooks and SSO add-on checks as the web), then
 *    redirects to `GET /mobile/sso/finish?challenge=`.
 * 3. Finish stores the new session token under a one-time code for two
 *    minutes and redirects to `nidus://sso?code=`. The sheet is ephemeral, so
 *    the browser copy of the cookie is discarded when it closes.
 * 4. The app posts `{ code, verifier }` to `/mobile/sso/exchange` and gets the
 *    session token, which it then sends as `Authorization: Bearer` (bearer
 *    plugin). The code is single use and only the holder of the verifier for
 *    the challenge can redeem it.
 */
export function mobileAuthPlugin() {
  return {
    id: "mobile-auth",
    endpoints: {
      mobileSsoStart: createAuthEndpoint("/mobile/sso/start", { method: "GET" }, async (authCtx) => {
        const slug = mobileCompanySlug(authCtx.query?.company);
        const challenge = authCtx.query?.challenge;
        if (!slug || !isChallenge(challenge)) {
          throw authCtx.redirect(appCallbackUrl({ error: "invalid_request" }));
        }
        const nonce = generateRandomString(24, "a-z", "A-Z", "0-9");
        return new Response(startPage({ slug, challenge, nonce }), {
          status: 200,
          headers: {
            "content-type": "text/html; charset=utf-8",
            "cache-control": "no-store",
            "referrer-policy": "no-referrer",
            "x-content-type-options": "nosniff",
            "content-security-policy": `default-src 'none'; script-src 'nonce-${nonce}'; style-src 'unsafe-inline'; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`,
          },
        });
      }),
      mobileSsoFinish: createAuthEndpoint("/mobile/sso/finish", { method: "GET" }, async (authCtx) => {
        const challenge = authCtx.query?.challenge;
        const error = authCtx.query?.error;
        if (typeof error === "string" && error) {
          throw authCtx.redirect(appCallbackUrl({ error: error.slice(0, 64) }));
        }
        if (!isChallenge(challenge)) {
          throw authCtx.redirect(appCallbackUrl({ error: "invalid_request" }));
        }
        const session = await getSessionFromCtx(authCtx).catch(() => null);
        if (!session) {
          throw authCtx.redirect(appCallbackUrl({ error: "no_session" }));
        }
        const code = generateRandomString(40, "a-z", "A-Z", "0-9");
        const stored = await authCtx.context.internalAdapter.createVerificationValue({
          identifier: `${MOBILE_HANDOFF_PREFIX}${code}`,
          value: JSON.stringify({ token: session.session.token, challenge }),
          expiresAt: new Date(Date.now() + MOBILE_HANDOFF_TTL_MS),
        });
        if (!stored) {
          throw authCtx.redirect(appCallbackUrl({ error: "handoff_failed" }));
        }
        throw authCtx.redirect(appCallbackUrl({ code }));
      }),
      mobileSsoExchange: createAuthEndpoint("/mobile/sso/exchange", { method: "POST" }, async (authCtx) => {
        const code = field(authCtx.body, "code");
        const verifier = field(authCtx.body, "verifier");
        if (!isHandoffCode(code) || !isVerifier(verifier)) throw exchangeFailure();
        const identifier = `${MOBILE_HANDOFF_PREFIX}${code}`;
        const row = await authCtx.context.internalAdapter.findVerificationValue(identifier).catch(() => null);
        if (!row) throw exchangeFailure();
        // Single use, whether or not the verifier matches.
        await authCtx.context.internalAdapter.deleteVerificationByIdentifier(identifier).catch(() => undefined);
        if (new Date(row.expiresAt).getTime() < Date.now()) throw exchangeFailure();
        let parsed: { token?: unknown; challenge?: unknown };
        try {
          parsed = JSON.parse(row.value) as typeof parsed;
        } catch {
          throw exchangeFailure();
        }
        if (typeof parsed.token !== "string" || typeof parsed.challenge !== "string") throw exchangeFailure();
        if (!(await verifierMatches(verifier, parsed.challenge))) throw exchangeFailure();
        const session = await authCtx.context.internalAdapter.findSession(parsed.token).catch(() => null);
        if (!session || new Date(session.session.expiresAt).getTime() < Date.now()) throw exchangeFailure();
        return authCtx.json({ token: parsed.token });
      }),
    },
  };
}
