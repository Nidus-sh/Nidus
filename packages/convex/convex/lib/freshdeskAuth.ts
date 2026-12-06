export async function tokenMatches(provided: string, secret: string) {
  if (!provided || !secret) {
    return false;
  }
  const encode = new TextEncoder();
  const digest = async (value: string) => {
    const bytes = new Uint8Array(await crypto.subtle.digest("SHA-256", encode.encode(value)));
    return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
  };
  const [left, right] = await Promise.all([digest(provided), digest(secret)]);
  let mismatch = 0;
  for (let index = 0; index < left.length; index += 1) {
    mismatch |= left.charCodeAt(index) ^ right.charCodeAt(index);
  }
  return mismatch === 0;
}

export function bearerToken(request: Request) {
  const header = request.headers.get("authorization")?.trim() ?? "";
  if (header.toLowerCase().startsWith("bearer ")) {
    return header.slice(7).trim();
  }
  return request.headers.get("x-itam-freshdesk-token")?.trim() ?? "";
}

/**
 * Token for the Freshdesk sidebar app. The sidebar runs in agents' browsers,
 * so it must not hold the webhook secret (which creates tickets). This token
 * is derived from the webhook secret, works only on the sidebar routes, and
 * changes when the webhook secret is rotated.
 */
export async function sidebarTokenFor(webhookSecret: string) {
  const encode = new TextEncoder();
  const key = await crypto.subtle.importKey("raw", encode.encode(webhookSecret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const mac = new Uint8Array(await crypto.subtle.sign("HMAC", key, encode.encode("freshdesk-sidebar:v1")));
  let binary = "";
  for (const byte of mac) binary += String.fromCharCode(byte);
  return `fds_${btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "")}`;
}
