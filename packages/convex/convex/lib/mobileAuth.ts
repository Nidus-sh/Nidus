import { isCompanySlug, normalizeCompanySlug } from "@itam/shared";

/**
 * Helpers for the native iOS sign-in handoff (see `mobileAuthPlugin.ts`).
 *
 * The app cannot read cookies from the browser sheet it opens for Microsoft
 * sign-in, so the browser leg ends with a one-time code redirected to the
 * app's `nidus://` scheme. The code is bound to a PKCE-style challenge: only
 * the app that started the flow (and holds the verifier) can exchange it.
 */

export const MOBILE_CALLBACK_SCHEME = "nidus";
export const MOBILE_SSO_CALLBACK = `${MOBILE_CALLBACK_SCHEME}://sso`;
export const MOBILE_HANDOFF_PREFIX = "mobile-sso:";
export const MOBILE_HANDOFF_TTL_MS = 2 * 60 * 1000;

const BASE64URL_43 = /^[A-Za-z0-9_-]{43}$/;
const VERIFIER = /^[A-Za-z0-9._~-]{43,128}$/;
const HANDOFF_CODE = /^[A-Za-z0-9]{32,64}$/;

/** SHA-256 of the verifier, base64url without padding (RFC 7636 S256). */
export function isChallenge(value: unknown): value is string {
  return typeof value === "string" && BASE64URL_43.test(value);
}

export function isVerifier(value: unknown): value is string {
  return typeof value === "string" && VERIFIER.test(value);
}

export function isHandoffCode(value: unknown): value is string {
  return typeof value === "string" && HANDOFF_CODE.test(value);
}

export function mobileCompanySlug(value: unknown) {
  if (typeof value !== "string") return null;
  const slug = normalizeCompanySlug(value);
  return slug && isCompanySlug(slug) ? slug : null;
}

function base64url(bytes: Uint8Array) {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export async function challengeFor(verifier: string) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier));
  return base64url(new Uint8Array(digest));
}

export async function verifierMatches(verifier: string, challenge: string) {
  if (!isVerifier(verifier) || !isChallenge(challenge)) return false;
  const actual = await challengeFor(verifier);
  let diff = actual.length ^ challenge.length;
  for (let i = 0; i < actual.length && i < challenge.length; i++) {
    diff |= actual.charCodeAt(i) ^ challenge.charCodeAt(i);
  }
  return diff === 0;
}

export function appCallbackUrl(params: Record<string, string>) {
  const url = new URL(MOBILE_SSO_CALLBACK);
  for (const [key, value] of Object.entries(params)) url.searchParams.set(key, value);
  return url.toString();
}

/**
 * Universal Link callback on the site (https://nidus.sh/mobile/sso/callback).
 * Unlike nidus://, only the Nidus app can claim it (apple-app-site-association
 * on the web Worker). Null when the site is not https (local dev).
 */
export function httpsCallbackUrl(params: Record<string, string>) {
  const site = process.env.SITE_URL?.trim().replace(/\/+$/, "") ?? "";
  if (!site.startsWith("https://")) return null;
  const url = new URL(`${site}/mobile/sso/callback`);
  for (const [key, value] of Object.entries(params)) url.searchParams.set(key, value);
  return url.toString();
}

/** Relative path, so Better Auth's callbackURL origin check accepts it. */
export function finishPath(challenge: string) {
  return `/api/auth/mobile/sso/finish?challenge=${encodeURIComponent(challenge)}`;
}

/** JSON for an inline script: `<`, `>` and `&` escaped so it cannot close the tag. */
function scriptJson(value: unknown) {
  return JSON.stringify(value)
    .replace(/</g, "\\u003c")
    .replace(/>/g, "\\u003e")
    .replace(/&/g, "\\u0026")
    .replace(/[\u2028\u2029]/g, (ch) => `\\u${ch.charCodeAt(0).toString(16)}`);
}

/**
 * The page the app opens in ASWebAuthenticationSession. It starts Microsoft
 * sign-in from this origin with the same call the web sign-in page makes, so
 * Better Auth's state cookie lands in the browser sheet and the callback
 * validates exactly as it does on the web.
 */
export function startPage(input: { slug: string; challenge: string; nonce: string; https?: boolean }) {
  const config = scriptJson({
    slug: input.slug,
    callbackURL: finishPath(input.challenge),
    fail: (input.https ? httpsCallbackUrl({ error: "start_failed" }) : null) ?? appCallbackUrl({ error: "start_failed" }),
  });
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light dark">
<title>Signing in to Nidus</title>
<style>body{font:16px -apple-system,system-ui,sans-serif;display:grid;place-items:center;min-height:100vh;margin:0}</style>
</head>
<body>
<p>Opening Microsoft sign-in…</p>
<script nonce="${input.nonce}">
(function () {
  var c = ${config};
  fetch("/api/auth/sign-in/social", {
    method: "POST",
    credentials: "include",
    headers: { "content-type": "application/json", "x-itam-company": c.slug },
    body: JSON.stringify({ provider: "microsoft", callbackURL: c.callbackURL, errorCallbackURL: c.callbackURL })
  })
    .then(function (r) { return r.ok ? r.json() : null; })
    .then(function (data) { location.replace(data && data.url ? data.url : c.fail); })
    .catch(function () { location.replace(c.fail); });
})();
</script>
</body>
</html>`;
}
