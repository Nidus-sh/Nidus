import { base64UrlToBytes, bytesToBase64Url } from "@itam/shared";
import type { EmailFooter } from "./templates";

/**
 * Email a person can turn off themselves, one list at a time. Account,
 * security, receipt and invite mail has no unsubscribe.
 *
 * - `alerts`: company alert rule emails (Profile → Notifications → Email).
 * - `digest`: the daily digest email.
 * - `billing`: trial and free-grant ending reminders to the workspace owner.
 */
export const UNSUBSCRIBE_LISTS = ["alerts", "digest", "billing"] as const;
export type UnsubscribeList = (typeof UNSUBSCRIBE_LISTS)[number];

export const UNSUBSCRIBE_LABEL: Record<UnsubscribeList, string> = {
  alerts: "alert emails",
  digest: "the daily digest email",
  billing: "billing reminder emails",
};

const encoder = new TextEncoder();
const decoder = new TextDecoder();

/**
 * Links never expire, so the token is stateless: `<base64url(userId.list)>.<HMAC>`.
 * The key derives from `BETTER_AUTH_SECRET` with its own label, so it signs
 * nothing else. Without the secret no link is offered.
 */
async function signingKey() {
  const secret = process.env.BETTER_AUTH_SECRET?.trim() ?? "";
  if (!secret) return null;
  return await crypto.subtle.importKey(
    "raw",
    encoder.encode(`nidus-email-unsubscribe:v1:${secret}`),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign", "verify"],
  );
}

function isList(value: string): value is UnsubscribeList {
  return (UNSUBSCRIBE_LISTS as readonly string[]).includes(value);
}

export async function unsubscribeToken(userId: string, list: UnsubscribeList) {
  const key = await signingKey();
  if (!key) return null;
  const payload = `${userId}.${list}`;
  const mac = new Uint8Array(await crypto.subtle.sign("HMAC", key, encoder.encode(payload)));
  return `${bytesToBase64Url(encoder.encode(payload))}.${bytesToBase64Url(mac)}`;
}

export async function readUnsubscribeToken(token: unknown): Promise<{ userId: string; list: UnsubscribeList } | null> {
  if (typeof token !== "string" || token.length > 200 || !/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]{43}$/.test(token)) {
    return null;
  }
  const key = await signingKey();
  if (!key) return null;
  const [encoded, mac] = token.split(".");
  let payload: string;
  let signature: Uint8Array<ArrayBuffer>;
  try {
    payload = decoder.decode(base64UrlToBytes(encoded));
    signature = new Uint8Array(base64UrlToBytes(mac));
  } catch {
    return null;
  }
  const valid = await crypto.subtle.verify("HMAC", key, signature, encoder.encode(payload));
  if (!valid) return null;
  const dot = payload.lastIndexOf(".");
  const userId = payload.slice(0, dot);
  const list = payload.slice(dot + 1);
  if (!userId || !isList(list)) return null;
  return { userId, list };
}

/**
 * The footer links and RFC 8058 one-click headers for one person and list.
 * `pageUrl` is the company's `/unsubscribe` page (confirms, offers undo); the
 * one-click POST goes straight to Convex so Gmail and Outlook can use it.
 */
export async function unsubscribeLinks(input: { userId: string; list: UnsubscribeList; baseUrl: string | null; reason: string }) {
  const manageUrl = input.baseUrl ? `${input.baseUrl}/profile#notifications` : null;
  const token = input.baseUrl ? await unsubscribeToken(input.userId, input.list) : null;
  if (!token || !input.baseUrl) {
    return { footer: { reason: input.reason, manageUrl } satisfies EmailFooter, headers: undefined };
  }
  const query = `token=${encodeURIComponent(token)}`;
  const footer: EmailFooter = { reason: input.reason, manageUrl, unsubscribeUrl: `${input.baseUrl}/unsubscribe?${query}` };
  const site = process.env.CONVEX_SITE_URL?.trim().replace(/\/+$/, "") ?? "";
  const headers = site.startsWith("https://")
    ? {
        "List-Unsubscribe": `<${site}/email/unsubscribe?${query}>`,
        "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
      }
    : undefined;
  return { footer, headers };
}
