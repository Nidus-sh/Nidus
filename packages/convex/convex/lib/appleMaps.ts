/**
 * Apple Maps Server API (#103): driving distance for web trip forms. The phone
 * app uses MapKit on the device instead.
 *
 * Credentials are a Maps ID private key from the Apple Developer account:
 * ITAM_APPLE_MAPS_TEAM_ID, ITAM_APPLE_MAPS_KEY_ID and ITAM_APPLE_MAPS_PRIVATE_KEY
 * (the .p8 PEM; "\n" escapes are accepted). Never log them.
 *
 * Flow: sign a short ES256 auth token (scope `server_api`), trade it at
 * /v1/token for a 30-minute access token (cached while this isolate lives),
 * then call /v1/directions once per leg.
 */
import { outboundFetch } from "./outbound";

const API = "https://maps-api.apple.com";
const AUTH_TOKEN_SECONDS = 10 * 60;
/** Refresh the access token this long before Apple says it expires. */
const ACCESS_TOKEN_MARGIN_MS = 60_000;

const APPLE_ID = /^[A-Z0-9]{10}$/;

export type AppleMapsConfig = { teamId: string; keyId: string; privateKey: string };

type Fetch = typeof fetch;

export function appleMapsConfig(env: Record<string, string | undefined> = process.env): AppleMapsConfig | null {
  const teamId = env.ITAM_APPLE_MAPS_TEAM_ID?.trim();
  const keyId = env.ITAM_APPLE_MAPS_KEY_ID?.trim();
  const privateKey = env.ITAM_APPLE_MAPS_PRIVATE_KEY?.trim();
  if (!teamId || !keyId || !privateKey) return null;
  // Apple team and key ids are 10 capitals or digits; anything else is a paste mistake.
  if (!APPLE_ID.test(teamId) || !APPLE_ID.test(keyId)) return null;
  const pem = privateKey.replace(/\\n/g, "\n");
  if (!/-----BEGIN PRIVATE KEY-----[\s\S]+-----END PRIVATE KEY-----/.test(pem)) return null;
  return { teamId, keyId, privateKey: pem };
}

function base64url(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function base64urlJson(value: unknown): string {
  return base64url(new TextEncoder().encode(JSON.stringify(value)));
}

function pemBody(pem: string): Uint8Array<ArrayBuffer> {
  const body = pem
    .replace(/-----BEGIN [^-]+-----/, "")
    .replace(/-----END [^-]+-----/, "")
    .replace(/\s+/g, "");
  const binary = atob(body);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
  return bytes;
}

/** The signed Maps auth token (JWT, ES256) that /v1/token accepts. */
export async function signMapsAuthToken(config: AppleMapsConfig, nowSeconds = Math.floor(Date.now() / 1000)): Promise<string> {
  const header = base64urlJson({ alg: "ES256", kid: config.keyId, typ: "JWT" });
  const payload = base64urlJson({
    iss: config.teamId,
    iat: nowSeconds,
    exp: nowSeconds + AUTH_TOKEN_SECONDS,
    scope: "server_api",
  });
  const key = await crypto.subtle.importKey(
    "pkcs8",
    pemBody(config.privateKey),
    { name: "ECDSA", namedCurve: "P-256" },
    false,
    ["sign"],
  );
  // WebCrypto returns the raw r || s form JWS wants.
  const signature = await crypto.subtle.sign(
    { name: "ECDSA", hash: "SHA-256" },
    key,
    new TextEncoder().encode(`${header}.${payload}`),
  );
  return `${header}.${payload}.${base64url(new Uint8Array(signature))}`;
}

export class AppleMapsError extends Error {
  readonly kind: "auth" | "not_found" | "no_route" | "unavailable";

  constructor(kind: AppleMapsError["kind"], message: string) {
    super(message);
    this.kind = kind;
  }
}

let cachedAccess: { keyId: string; token: string; expiresAt: number } | null = null;

/** For tests. */
export function resetAppleMapsTokenCache() {
  cachedAccess = null;
}

async function accessToken(config: AppleMapsConfig, fetchImpl: Fetch, now: number): Promise<string> {
  if (cachedAccess && cachedAccess.keyId === config.keyId && cachedAccess.expiresAt > now) {
    return cachedAccess.token;
  }
  let authToken: string;
  try {
    authToken = await signMapsAuthToken(config, Math.floor(now / 1000));
  } catch {
    throw new AppleMapsError("auth", "The Apple Maps private key could not be read.");
  }
  const response = await fetchImpl(`${API}/v1/token`, { headers: { Authorization: `Bearer ${authToken}` } });
  if (response.status === 401 || response.status === 403) {
    throw new AppleMapsError("auth", "Apple Maps refused the Nidus credentials.");
  }
  if (!response.ok) {
    throw new AppleMapsError("unavailable", `Apple Maps did not answer (${response.status}).`);
  }
  const body = (await response.json()) as { accessToken?: unknown; expiresInSeconds?: unknown };
  if (typeof body.accessToken !== "string") {
    throw new AppleMapsError("unavailable", "Apple Maps sent no access token.");
  }
  const seconds = typeof body.expiresInSeconds === "number" ? body.expiresInSeconds : 1800;
  cachedAccess = { keyId: config.keyId, token: body.accessToken, expiresAt: now + seconds * 1000 - ACCESS_TOKEN_MARGIN_MS };
  return body.accessToken;
}

/** Driving distance in meters of Apple's first route between two addresses or place names. */
async function legMeters(token: string, origin: string, destination: string, fetchImpl: Fetch): Promise<number> {
  const query = new URLSearchParams({ origin, destination, transportType: "Automobile" });
  const response = await fetchImpl(`${API}/v1/directions?${query.toString()}`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (response.status === 401) {
    cachedAccess = null;
    throw new AppleMapsError("auth", "Apple Maps refused the Nidus credentials.");
  }
  if (response.status === 404 || response.status === 400) {
    throw new AppleMapsError("not_found", `Apple Maps could not find a route from “${origin}” to “${destination}”.`);
  }
  if (!response.ok) {
    throw new AppleMapsError("unavailable", `Apple Maps did not answer (${response.status}).`);
  }
  const body = (await response.json()) as { routes?: { distanceMeters?: unknown }[] };
  const meters = body.routes?.[0]?.distanceMeters;
  if (typeof meters !== "number" || !Number.isFinite(meters)) {
    throw new AppleMapsError("no_route", `Apple Maps found no driving route from “${origin}” to “${destination}”.`);
  }
  return meters;
}

/** Meters for each leg between consecutive places, in order. */
export async function drivingLegsMeters(
  config: AppleMapsConfig,
  places: readonly string[],
  fetchImpl: Fetch = outboundFetch,
  now = Date.now(),
): Promise<number[]> {
  const token = await accessToken(config, fetchImpl, now);
  const legs: number[] = [];
  for (let index = 0; index + 1 < places.length; index += 1) {
    legs.push(await legMeters(token, places[index]!, places[index + 1]!, fetchImpl));
  }
  return legs;
}
