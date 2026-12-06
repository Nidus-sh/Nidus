import { APIError, createAuthEndpoint, getSessionFromCtx } from "better-auth/api";
import { generateRandomString } from "better-auth/crypto";
import {
  MOBILE_HANDOFF_PREFIX,
  MOBILE_HANDOFF_TTL_MS,
  appCallbackUrl,
  httpsCallbackUrl,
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

/**
 * Binds `/finish` to a sign-in that this same browser started at `/start`.
 * Without it, any app that registers the nidus:// scheme could open
 * `/finish?challenge=<its own>` in a browser that already has a web session
 * and receive a code for that session.
 */
export const MOBILE_SSO_COOKIE = "nidus_mobile_sso";
const MOBILE_SSO_COOKIE_TTL_S = 10 * 60;
const MOBILE_SSO_COOKIE_PATH = "/api/auth/mobile/sso";

/**
 * The start runs on the company host (`acme.nidus.sh`), but Microsoft returns to the
 * apex (`nidus.sh/api/auth/callback/microsoft`, Better Auth 1.7 picks it) and `/finish`
 * runs there. A host-only cookie never reached `/finish`, so every app sign-in ended in
 * `not_started_here`. Scope it like Better Auth's own cookies (`crossSubDomainCookies`).
 * Undefined on localhost, where there is one host.
 */
export function mobileSsoCookieDomain(options: { advanced?: { crossSubDomainCookies?: { enabled?: boolean; domain?: string } } }) {
  const cross = options.advanced?.crossSubDomainCookies;
  return cross?.enabled && cross.domain ? cross.domain : undefined;
}

export function mobileSsoSetCookie(signed: string, input: { secure: boolean; domain?: string }) {
  const domain = input.domain ? `; Domain=${input.domain}` : "";
  const secure = input.secure ? "; Secure" : "";
  return `${MOBILE_SSO_COOKIE}=${signed}; Path=${MOBILE_SSO_COOKIE_PATH}; Max-Age=${MOBILE_SSO_COOKIE_TTL_S}${domain}; HttpOnly; SameSite=Lax${secure}`;
}
/** Clock slack between the start stamp and the session's createdAt. */
const SESSION_CREATED_SLACK_MS = 5_000;

/** `https` means the app asked for the Universal Link callback; it is signed with the rest, so it cannot be switched. */
export function mobileSsoCookieValue(challenge: string, startedAt: number, https = false) {
  return `${challenge}.${startedAt}${https ? ".h" : ""}`;
}

export function readMobileSsoCookie(value: string | null | undefined) {
  if (!value) return null;
  const [challenge, stamp, flag, extra] = value.split(".");
  const startedAt = Number(stamp);
  if (!challenge || !isChallenge(challenge) || !Number.isSafeInteger(startedAt) || extra !== undefined || (flag !== undefined && flag !== "h")) {
    return null;
  }
  return { challenge, startedAt, https: flag === "h" };
}

/** Where the app is sent back: the Universal Link when the start asked for it, else nidus://. */
function callbackFor(https: boolean, params: Record<string, string>) {
  return (https ? httpsCallbackUrl(params) : null) ?? appCallbackUrl(params);
}

/**
 * True when the finish request belongs to a start in this browser and the
 * session was created after that start (a new Microsoft sign-in), not an
 * older web session that happened to be in the cookie jar.
 */
export function finishAllowed(
  cookie: { challenge: string; startedAt: number } | null,
  challenge: string,
  sessionCreatedAt: number,
  now: number,
) {
  if (!cookie || cookie.challenge !== challenge) return false;
  if (now - cookie.startedAt > MOBILE_SSO_COOKIE_TTL_S * 1000 || cookie.startedAt > now + SESSION_CREATED_SLACK_MS) return false;
  return sessionCreatedAt + SESSION_CREATED_SLACK_MS >= cookie.startedAt;
}

const encoder = new TextEncoder();

async function cookieKey(secret: string) {
  return await crypto.subtle.importKey("raw", encoder.encode(`mobile-sso-cookie:${secret}`), { name: "HMAC", hash: "SHA-256" }, false, [
    "sign",
    "verify",
  ]);
}

function toBase64Url(bytes: Uint8Array) {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function fromBase64Url(value: string) {
  const binary = atob(value.replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(binary, (char) => char.charCodeAt(0));
}

export async function signMobileSsoCookie(secret: string, value: string) {
  const signature = await crypto.subtle.sign("HMAC", await cookieKey(secret), encoder.encode(value));
  return `${value}~${toBase64Url(new Uint8Array(signature))}`;
}

export async function verifyMobileSsoCookie(secret: string, cookie: string | null) {
  if (!cookie || cookie.length > 300) return null;
  const split = cookie.lastIndexOf("~");
  if (split <= 0) return null;
  const value = cookie.slice(0, split);
  try {
    const ok = await crypto.subtle.verify(
      "HMAC",
      await cookieKey(secret),
      fromBase64Url(cookie.slice(split + 1)) as BufferSource,
      encoder.encode(value),
    );
    return ok ? value : null;
  } catch {
    return null;
  }
}

function cookieValue(request: Request | undefined, name: string) {
  const header = request?.headers.get("cookie");
  if (!header) return null;
  for (const part of header.split(";")) {
    const [key, ...rest] = part.trim().split("=");
    if (key === name) return rest.join("=");
  }
  return null;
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
        // New app builds ask for the https Universal Link callback; older ones get nidus://.
        const https = authCtx.query?.callback === "https" && httpsCallbackUrl({}) !== null;
        const signed = await signMobileSsoCookie(authCtx.context.secret, mobileSsoCookieValue(challenge, Date.now(), https));
        const secure = authCtx.context.baseURL.startsWith("https:") ? "; Secure" : "";
        return new Response(startPage({ slug, challenge, nonce, https }), {
          status: 200,
          headers: {
            "set-cookie": mobileSsoSetCookie(signed, { secure: secure !== "", domain: mobileSsoCookieDomain(authCtx.context.options) }),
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
        const started = readMobileSsoCookie(
          await verifyMobileSsoCookie(authCtx.context.secret, cookieValue(authCtx.request, MOBILE_SSO_COOKIE)),
        );
        const back = (params: Record<string, string>) => callbackFor(Boolean(started?.https), params);
        if (typeof error === "string" && error) {
          throw authCtx.redirect(back({ error: error.slice(0, 64) }));
        }
        if (!isChallenge(challenge)) {
          throw authCtx.redirect(back({ error: "invalid_request" }));
        }
        const session = await getSessionFromCtx(authCtx).catch(() => null);
        if (!session) {
          throw authCtx.redirect(back({ error: "no_session" }));
        }
        if (!finishAllowed(started, challenge, new Date(session.session.createdAt).getTime(), Date.now())) {
          throw authCtx.redirect(back({ error: "not_started_here" }));
        }
        const domain = mobileSsoCookieDomain(authCtx.context.options);
        authCtx.setCookie(MOBILE_SSO_COOKIE, "", { path: MOBILE_SSO_COOKIE_PATH, maxAge: 0, ...(domain ? { domain } : {}) });
        const code = generateRandomString(40, "a-z", "A-Z", "0-9");
        const stored = await authCtx.context.internalAdapter.createVerificationValue({
          identifier: `${MOBILE_HANDOFF_PREFIX}${code}`,
          value: JSON.stringify({ token: session.session.token, challenge }),
          expiresAt: new Date(Date.now() + MOBILE_HANDOFF_TTL_MS),
        });
        if (!stored) {
          throw authCtx.redirect(back({ error: "handoff_failed" }));
        }
        throw authCtx.redirect(back({ code }));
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
