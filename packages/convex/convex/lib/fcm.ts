import { bytesToBase64Url } from "@itam/shared";
import { outboundFetch } from "./outbound";

/**
 * Firebase Cloud Messaging (HTTP v1) auth and payload helpers for Android push.
 * Env on Convex (never printed or committed):
 *   FCM_SERVICE_ACCOUNT_JSON  (or FCM_PROJECT_ID + FCM_CLIENT_EMAIL + FCM_PRIVATE_KEY)
 * Without them, Android push stays `not_configured`.
 */
export type FcmConfig = {
  projectId: string;
  clientEmail: string;
  privateKeyPem: string;
};

export function fcmConfig(): FcmConfig | null {
  const rawJson = process.env.FCM_SERVICE_ACCOUNT_JSON?.trim();
  if (rawJson?.startsWith("{")) {
    try {
      const parsed = JSON.parse(rawJson) as { project_id?: unknown; client_email?: unknown; private_key?: unknown };
      const projectId = typeof parsed.project_id === "string" ? parsed.project_id.trim() : "";
      const clientEmail = typeof parsed.client_email === "string" ? parsed.client_email.trim() : "";
      const privateKeyPem = typeof parsed.private_key === "string" ? parsed.private_key.replace(/\\n/g, "\n").trim() : "";
      if (projectId && clientEmail.includes("@") && privateKeyPem.includes("BEGIN PRIVATE KEY")) {
        return { projectId, clientEmail, privateKeyPem };
      }
    } catch {
      return null;
    }
  }
  const projectId = process.env.FCM_PROJECT_ID?.trim() ?? "";
  const clientEmail = process.env.FCM_CLIENT_EMAIL?.trim() ?? "";
  const privateKeyPem = (process.env.FCM_PRIVATE_KEY ?? "").replace(/\\n/g, "\n").trim();
  if (!projectId || !clientEmail.includes("@") || !privateKeyPem.includes("BEGIN PRIVATE KEY")) {
    return null;
  }
  return { projectId, clientEmail, privateKeyPem };
}

function pemBytes(pem: string) {
  const body = pem.replace(/-----(BEGIN|END) PRIVATE KEY-----/g, "").replace(/\s+/g, "");
  return Uint8Array.from(atob(body), (char) => char.charCodeAt(0));
}

/** Signs a Google service-account JWT (RS256) and exchanges it for an OAuth2 access token. */
export async function googleServiceAccessToken(
  clientEmail: string,
  privateKeyPem: string,
  scope: string,
  nowSeconds: number,
): Promise<string> {
  const encode = (value: unknown) => bytesToBase64Url(new TextEncoder().encode(JSON.stringify(value)));
  const signingInput = `${encode({ alg: "RS256", typ: "JWT" })}.${encode({
    iss: clientEmail,
    scope,
    aud: "https://oauth2.googleapis.com/token",
    iat: nowSeconds,
    exp: nowSeconds + 3600,
  })}`;
  const key = await crypto.subtle.importKey(
    "pkcs8",
    pemBytes(privateKeyPem) as BufferSource,
    { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const signature = new Uint8Array(
    await crypto.subtle.sign({ name: "RSASSA-PKCS1-v1_5" }, key, new TextEncoder().encode(signingInput)),
  );
  const assertion = `${signingInput}.${bytesToBase64Url(signature)}`;
  const body = new URLSearchParams({
    grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
    assertion,
  });
  const response = await outboundFetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: body.toString(),
  });
  const json = (await response.json().catch(() => null)) as { access_token?: unknown } | null;
  if (!response.ok || typeof json?.access_token !== "string") {
    throw new Error(`Google OAuth token exchange failed (${response.status}).`);
  }
  return json.access_token;
}

export function fcmPayload(
  token: string,
  args: { title: string; body: string; href: string | null; notificationId: string },
) {
  const data: Record<string, string> = { notificationId: args.notificationId };
  if (args.href) data.href = args.href;
  return JSON.stringify({
    message: {
      token,
      notification: {
        title: args.title.slice(0, 140),
        body: args.body.slice(0, 400),
      },
      data,
      android: {
        priority: "HIGH",
        notification: {
          channel_id: "alerts",
          sound: "default",
        },
      },
    },
  });
}
