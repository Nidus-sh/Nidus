import * as Crypto from "expo-crypto";
import * as SecureStore from "expo-secure-store";
import { type Backend, ssoOrigin, usesUniversalLinkCallback } from "./backend";
import { isCancelled } from "./safety";

/**
 * Better Auth on the Convex site (`https://<deployment>.convex.site/api/auth`).
 * No cookies: the session token comes back in the `set-auth-token` header
 * (bearer plugin) and goes out as `Authorization: Bearer`. The company is
 * picked with the same `x-itam-company` header the web sends.
 */
export class NidusError extends Error {
  code?: string;
  status?: number;
  constructor(message: string, code?: string, status?: number) {
    super(message);
    this.code = code;
    this.status = status;
  }
}

export const NETWORK_ERROR = "Could not reach Nidus. Check your connection and try again.";

type SendOptions = {
  method?: "GET" | "POST";
  slug?: string;
  bearer?: string;
  json?: unknown;
};

async function send(backend: Backend, path: string, options: SendOptions = {}) {
  const headers: Record<string, string> = { accept: "application/json" };
  if (options.slug) headers["x-itam-company"] = options.slug;
  if (options.bearer) headers.authorization = `Bearer ${options.bearer}`;
  if (options.json !== undefined) headers["content-type"] = "application/json";
  let response: Response;
  try {
    response = await fetch(`${backend.siteUrl}/api/auth/${path}`, {
      method: options.method ?? "POST",
      headers,
      body: options.json === undefined ? undefined : JSON.stringify(options.json),
      credentials: "omit",
    });
  } catch (error) {
    // Called off on purpose: pass it on as is, so it isn't shown as "Could not reach Nidus".
    if (isCancelled(error)) throw error;
    throw new NidusError(NETWORK_ERROR);
  }
  const text = await response.text();
  let data: Record<string, unknown> = {};
  try {
    data = text ? JSON.parse(text) : {};
  } catch {
    data = {};
  }
  if (!response.ok) {
    if (response.status === 401 && typeof data.message !== "string") {
      throw new NidusError("Your session ended. Sign in again.", "UNAUTHORIZED", 401);
    }
    throw new NidusError(
      typeof data.message === "string" ? data.message : `Something went wrong (${response.status}).`,
      typeof data.code === "string" ? data.code : undefined,
      response.status,
    );
  }
  return { data, token: response.headers.get("set-auth-token") };
}

export type PasswordSignIn = { kind: "signedIn"; token: string } | { kind: "secondFactorRequired" };

export async function signInWithPassword(
  backend: Backend,
  input: { slug: string; email: string; password: string; code?: string },
): Promise<PasswordSignIn> {
  const body: Record<string, string> = { email: input.email, password: input.password };
  if (input.code) body.code = input.code;
  const { data, token } = await send(backend, "company/sign-in", { slug: input.slug, json: body });
  if (data.secondFactorRequired === true) return { kind: "secondFactorRequired" };
  if (!token) throw new NidusError("Sign-in failed. Check the company, email and password.");
  return { kind: "signedIn", token };
}

/** Returns the rotated session token for this device. */
export async function changePassword(backend: Backend, session: string, current: string, next: string) {
  const { token } = await send(backend, "company/change-password", {
    bearer: session,
    json: { currentPassword: current, newPassword: next },
  });
  return token;
}

/** Signs in as the shared demo user (`lib/demoSignInPlugin.ts`). */
export async function signInDemo(backend: Backend) {
  const { token } = await send(backend, "demo/sign-in", { json: {} });
  if (!token) throw new NidusError("The demo could not open. Try again in a minute.");
  return token;
}

/** Emails the owner a confirmation link (#99). Nothing is created until it is opened. */
export async function requestSignup(
  backend: Backend,
  input: { name: string; slug: string; ownerName: string; email: string; password: string; client: "ios" | "android" },
) {
  await send(backend, "signup/request", { json: { ...input, plan: { kind: "trial" } } });
}

export type SignupConfirmation =
  | { kind: "signedIn"; token: string; slug: string }
  | { kind: "alreadyConfirmed"; slug?: string };

export async function confirmSignup(backend: Backend, token: string): Promise<SignupConfirmation> {
  const { data, token: session } = await send(backend, "signup/confirm", { json: { token } });
  const slug = typeof data.slug === "string" ? data.slug : undefined;
  if (data.ok === true && slug && session) return { kind: "signedIn", token: session, slug };
  return { kind: "alreadyConfirmed", slug };
}

// Microsoft: PKCE handoff (`packages/convex/convex/lib/mobileAuthPlugin.ts`).

function base64Url(bytes: Uint8Array) {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/** Fails loudly: there is no fallback to a weaker random source. */
export async function createPkce() {
  let bytes: Uint8Array;
  try {
    bytes = Crypto.getRandomBytes(32);
  } catch {
    throw new NidusError("This device could not start a secure sign-in. Try again.");
  }
  if (!(bytes instanceof Uint8Array) || bytes.length !== 32) {
    throw new NidusError("This device could not start a secure sign-in. Try again.");
  }
  const verifier = base64Url(bytes);
  const digest = await Crypto.digest(Crypto.CryptoDigestAlgorithm.SHA256, new TextEncoder().encode(verifier));
  return { verifier, challenge: base64Url(new Uint8Array(digest)) };
}

export function microsoftStartUrl(backend: Backend, slug: string, challenge: string) {
  const params = new URLSearchParams({ company: slug, challenge });
  if (usesUniversalLinkCallback(backend)) params.set("callback", "https");
  return `${ssoOrigin(backend, slug)}/api/auth/mobile/sso/start?${params.toString()}`;
}

export function microsoftCallbackUrl(backend: Backend) {
  return usesUniversalLinkCallback(backend) ? "https://nidus.sh/mobile/sso/callback" : "nidus://sso";
}

const PENDING_SSO_KEY = "nidus.pendingSso";
const PENDING_SSO_KEYCHAIN = { keychainService: "sh.nidus.app.session" } as const;
const PENDING_SSO_TTL_MS = 10 * 60 * 1000;

export type PendingSso = {
  verifier: string;
  backendId: Backend["id"];
  callbackUrl: string;
  startedAt: number;
};

let pendingSsoMemory: PendingSso | null = null;

/** Saves the in-flight PKCE verifier so Android sign-in survives MFA app switches and process restarts. */
export async function savePendingSso(pending: PendingSso) {
  pendingSsoMemory = pending;
  await SecureStore.setItemAsync(PENDING_SSO_KEY, JSON.stringify(pending), PENDING_SSO_KEYCHAIN).catch(() => undefined);
}

/** Reads and clears the in-flight PKCE verifier (single use, 10-minute window). */
export async function consumePendingSso(): Promise<PendingSso | null> {
  let pending = pendingSsoMemory;
  pendingSsoMemory = null;
  const raw = await SecureStore.getItemAsync(PENDING_SSO_KEY, PENDING_SSO_KEYCHAIN).catch(() => null);
  await SecureStore.deleteItemAsync(PENDING_SSO_KEY, PENDING_SSO_KEYCHAIN).catch(() => undefined);
  if (!pending && raw) {
    try {
      const parsed = JSON.parse(raw) as Partial<PendingSso>;
      if (
        typeof parsed.verifier === "string" &&
        (parsed.backendId === "production" || parsed.backendId === "development") &&
        typeof parsed.callbackUrl === "string" &&
        typeof parsed.startedAt === "number"
      ) {
        pending = {
          verifier: parsed.verifier,
          backendId: parsed.backendId,
          callbackUrl: parsed.callbackUrl,
          startedAt: parsed.startedAt,
        };
      }
    } catch {
      pending = null;
    }
  }
  if (!pending || Date.now() - pending.startedAt > PENDING_SSO_TTL_MS) return null;
  return pending;
}

export async function clearPendingSso() {
  pendingSsoMemory = null;
  await SecureStore.deleteItemAsync(PENDING_SSO_KEY, PENDING_SSO_KEYCHAIN).catch(() => undefined);
}

export async function exchangeMicrosoftCode(backend: Backend, code: string, verifier: string) {
  const { data } = await send(backend, "mobile/sso/exchange", { json: { code, verifier } });
  if (typeof data.token !== "string" || !data.token) {
    throw new NidusError("Microsoft sign-in did not complete. Try again.");
  }
  return data.token;
}

const MICROSOFT_MESSAGES: Record<string, string> = {
  access_denied: "Microsoft sign-in was cancelled.",
  not_member: "Your Microsoft account is not a member of this company.",
  sso_not_configured: "This company has not finished setting up Microsoft sign-in.",
};

export function microsoftMessage(code: string) {
  return MICROSOFT_MESSAGES[code] ?? `Microsoft sign-in failed (${code}).`;
}

// Session.

/** A short-lived Convex JWT for this session (`@convex-dev/better-auth`). */
export async function convexToken(backend: Backend, session: string) {
  const { data } = await send(backend, "convex/token", { method: "GET", bearer: session });
  if (typeof data.token !== "string" || !data.token) {
    throw new NidusError("Your session ended. Sign in again.", "UNAUTHORIZED", 401);
  }
  return data.token;
}

export async function signOut(backend: Backend, session: string) {
  await send(backend, "sign-out", { bearer: session, json: {} }).catch(() => undefined);
}

/** A signed-in POST to a Better Auth plugin endpoint (owner recovery, passkeys). */
export async function authPost(backend: Backend, path: string, session: string, json: unknown, slug?: string) {
  return (await send(backend, path, { bearer: session, json, slug })).data;
}
