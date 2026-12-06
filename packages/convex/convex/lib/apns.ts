import { bytesToBase64Url } from "@itam/shared";

/**
 * APNs token-based auth. Env on the Convex deployment:
 *   APNS_KEY_ID, APNS_TEAM_ID, APNS_PRIVATE_KEY (the .p8 file's PEM), APNS_BUNDLE_ID.
 * Without them the push channel stays `not_configured`.
 */
export type ApnsConfig = { keyId: string; teamId: string; privateKeyPem: string; bundleId: string };

export function apnsConfig(): ApnsConfig | null {
  const keyId = process.env.APNS_KEY_ID?.trim() ?? "";
  const teamId = process.env.APNS_TEAM_ID?.trim() ?? "";
  const privateKeyPem = (process.env.APNS_PRIVATE_KEY ?? "").replace(/\\n/g, "\n").trim();
  const bundleId = process.env.APNS_BUNDLE_ID?.trim() ?? "";
  if (!/^[A-Z0-9]{10}$/.test(keyId) || !/^[A-Z0-9]{10}$/.test(teamId) || !privateKeyPem.includes("BEGIN PRIVATE KEY") || !bundleId) {
    return null;
  }
  return { keyId, teamId, privateKeyPem, bundleId };
}

function pemBytes(pem: string) {
  const body = pem.replace(/-----(BEGIN|END) PRIVATE KEY-----/g, "").replace(/\s+/g, "");
  return Uint8Array.from(atob(body), (char) => char.charCodeAt(0));
}

/** ES256 provider token. APNs accepts one for up to an hour; callers cache it. */
export async function apnsProviderToken(config: ApnsConfig, nowSeconds: number) {
  const encode = (value: unknown) => bytesToBase64Url(new TextEncoder().encode(JSON.stringify(value)));
  const signingInput = `${encode({ alg: "ES256", kid: config.keyId })}.${encode({ iss: config.teamId, iat: nowSeconds })}`;
  const key = await crypto.subtle.importKey("pkcs8", pemBytes(config.privateKeyPem) as BufferSource, { name: "ECDSA", namedCurve: "P-256" }, false, ["sign"]);
  // WebCrypto returns the raw r||s signature JWS ES256 expects.
  const signature = new Uint8Array(await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, key, new TextEncoder().encode(signingInput)));
  return `${signingInput}.${bytesToBase64Url(signature)}`;
}

/**
 * The APNs topic for a device: its own bundle id when it is the configured app or a sibling build of it
 * (`sh.nidus.app.devbuild` beside `sh.nidus.app.prod`), so a Debug build signed in to prod still gets alerts.
 * The team's APNs key covers every app in the team. Anything else falls back to `APNS_BUNDLE_ID`.
 */
export function apnsTopic(config: ApnsConfig, deviceBundleId: string | null | undefined) {
  if (!deviceBundleId || deviceBundleId === config.bundleId) return config.bundleId;
  const family = config.bundleId.slice(0, config.bundleId.lastIndexOf(".") + 1);
  return family.length > 1 && deviceBundleId.startsWith(family) && !deviceBundleId.slice(family.length).includes(".")
    ? deviceBundleId
    : config.bundleId;
}

export function apnsPayload(args: { title: string; body: string; href: string | null; notificationId: string }) {
  return JSON.stringify({
    aps: { alert: { title: args.title.slice(0, 140), body: args.body.slice(0, 400) }, sound: "default" },
    href: args.href,
    notificationId: args.notificationId,
  });
}
