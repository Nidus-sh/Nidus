"use node";
/**
 * App Store Server Notifications V2 (#100), posted to `/appstore/notifications`
 * (http.ts). Node runtime so the signed payload can be checked with
 * `node:crypto` X.509 before anything else happens.
 *
 * The signature and certificate chain are verified the way Apple's App Store
 * Server Library does (`verifyAppleJws`). A forged or unsigned body is dropped
 * here, with no call to Apple. A verified one still only names a transaction:
 * the subscription is refetched from the App Store Server API in the
 * environment the notification came from, so order and replays never matter.
 */
import { X509Certificate, verify as verifySignature } from "node:crypto";
import { v } from "convex/values";
import { internal } from "./_generated/api";
import { internalAction } from "./_generated/server";
import { AppStoreError, appStoreConfig, appStoreEnvironmentAccepted, fetchAppStoreSubscription } from "./lib/appStore";

/** Apple Root CA - G3 (https://www.apple.com/certificateauthority/), SHA-256 of the DER. */
export const APPLE_ROOT_CA_G3_SHA256 = "63:34:3A:BF:B8:9A:6A:03:EB:B5:7E:9B:3F:5F:A7:BE:7C:4F:5C:75:6F:30:17:B3:A8:C4:88:C3:65:3E:91:79";

/** Roots a chain may end in. Only tests add to it. */
export const trustedAppleRoots = new Set([APPLE_ROOT_CA_G3_SHA256]);

// DER-encoded OIDs: 1.2.840.113635.100.6.2.1 (Apple WWDR intermediate) and 1.2.840.113635.100.6.11.1 (App Store receipt signing).
const INTERMEDIATE_MARKER = Buffer.from([0x06, 0x0a, 0x2a, 0x86, 0x48, 0x86, 0xf7, 0x63, 0x64, 0x06, 0x02, 0x01]);
const LEAF_MARKER = Buffer.from([0x06, 0x0a, 0x2a, 0x86, 0x48, 0x86, 0xf7, 0x63, 0x64, 0x06, 0x0b, 0x01]);

const MAX_JWS = 100_000;

function base64UrlJson(part: string): Record<string, unknown> | null {
  try {
    const value = JSON.parse(Buffer.from(part, "base64url").toString("utf8")) as unknown;
    return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

function validAt(cert: X509Certificate, at: number) {
  return Date.parse(cert.validFrom) <= at && at <= Date.parse(cert.validTo);
}

function signedBy(child: X509Certificate, parent: X509Certificate) {
  try {
    return child.checkIssued(parent) && child.verify(parent.publicKey);
  } catch {
    return false;
  }
}

/**
 * The payload of a JWS the App Store signed, or null.
 *
 * 1. ES256 with an `x5c` chain of exactly three certificates.
 * 2. The last is a pinned root (Apple Root CA - G3).
 * 3. Each certificate is signed by the next and valid at the payload's
 *    `signedDate` (Apple retries notifications for days).
 * 4. The intermediate is a CA and carries Apple's WWDR marker; the leaf is
 *    not a CA and carries the App Store receipt-signing marker.
 * 5. The JWS signature checks out with the leaf's key.
 */
export function verifyAppleJws(jws: string, now = Date.now()): Record<string, unknown> | null {
  if (typeof jws !== "string" || jws.length > MAX_JWS) return null;
  const parts = jws.split(".");
  if (parts.length !== 3 || parts.some((part) => !/^[A-Za-z0-9_-]+$/.test(part))) return null;
  const [headerPart, payloadPart, signaturePart] = parts as [string, string, string];
  const header = base64UrlJson(headerPart);
  const payload = base64UrlJson(payloadPart);
  if (!header || !payload || header.alg !== "ES256") return null;
  const x5c = header.x5c;
  if (!Array.isArray(x5c) || x5c.length !== 3 || !x5c.every((item) => typeof item === "string" && item.length < 10_000)) return null;
  let chain: X509Certificate[];
  try {
    chain = (x5c as string[]).map((der) => new X509Certificate(Buffer.from(der, "base64")));
  } catch {
    return null;
  }
  const [leaf, intermediate, root] = chain as [X509Certificate, X509Certificate, X509Certificate];
  if (!trustedAppleRoots.has(root.fingerprint256.toUpperCase())) return null;
  const signedDate = typeof payload.signedDate === "number" && Number.isFinite(payload.signedDate) ? payload.signedDate : now;
  if (!chain.every((cert) => validAt(cert, signedDate))) return null;
  if (!signedBy(root, root) || !signedBy(intermediate, root) || !signedBy(leaf, intermediate)) return null;
  if (!intermediate.ca || leaf.ca) return null;
  if (!intermediate.raw.includes(INTERMEDIATE_MARKER) || !leaf.raw.includes(LEAF_MARKER)) return null;
  const signature = Buffer.from(signaturePart, "base64url");
  if (signature.length !== 64) return null;
  try {
    const ok = verifySignature("sha256", Buffer.from(`${headerPart}.${payloadPart}`), { key: leaf.publicKey, dsaEncoding: "ieee-p1363" }, signature);
    return ok ? payload : null;
  } catch {
    return null;
  }
}

export type VerifiedAppStoreNotification = {
  notificationType: string | null;
  bundleId: string | null;
  environment: "Production" | "Sandbox" | null;
  originalTransactionId: string;
};

/**
 * A V2 notification whose outer payload and inner `signedTransactionInfo`
 * both verify. Null otherwise, and for notification types without a
 * transaction (TEST and the like).
 */
export function verifyAppStoreNotification(signedPayload: string, now = Date.now()): VerifiedAppStoreNotification | null {
  const payload = verifyAppleJws(signedPayload, now);
  const data = payload?.data;
  if (!payload || !data || typeof data !== "object") return null;
  const fields = data as Record<string, unknown>;
  const transaction = typeof fields.signedTransactionInfo === "string" ? verifyAppleJws(fields.signedTransactionInfo, now) : null;
  const originalTransactionId = transaction?.originalTransactionId;
  if (typeof originalTransactionId !== "string" || !/^\d{1,30}$/.test(originalTransactionId)) return null;
  const environment = fields.environment;
  return {
    notificationType: typeof payload.notificationType === "string" ? payload.notificationType : null,
    bundleId: typeof fields.bundleId === "string" ? fields.bundleId : null,
    environment: environment === "Production" || environment === "Sandbox" ? environment : null,
    originalTransactionId,
  };
}

/**
 * Answers 200 for anything it cannot use, so Apple stops retrying; 500 when
 * Apple's API failed, so it retries.
 */
export const receiveNotification = internalAction({
  args: { body: v.string() },
  returns: v.object({ status: v.number(), message: v.string() }),
  handler: async (ctx, args): Promise<{ status: number; message: string }> => {
    const config = appStoreConfig();
    if (!config) return { status: 503, message: "not configured" };
    let signedPayload: unknown = null;
    try {
      signedPayload = (JSON.parse(args.body) as { signedPayload?: unknown }).signedPayload;
    } catch {
      return { status: 400, message: "bad body" };
    }
    const found = typeof signedPayload === "string" ? verifyAppStoreNotification(signedPayload) : null;
    if (!found) return { status: 200, message: "ignored" };
    if (found.bundleId !== config.bundleId || !found.environment || !appStoreEnvironmentAccepted(config, found.environment)) {
      return { status: 200, message: "ignored" };
    }
    try {
      const snapshot = await fetchAppStoreSubscription(config, found.originalTransactionId, found.originalTransactionId, found.environment);
      if (!snapshot) return { status: 200, message: "unknown subscription" };
      const result = await ctx.runMutation(internal.appStore.applySubscription, { snapshot, tenantId: null });
      return { status: 200, message: result.status };
    } catch (error) {
      if (error instanceof AppStoreError) {
        console.error(`[appstore] notification ${found.notificationType ?? "?"}: ${error.message}`);
        return { status: 500, message: "retry" };
      }
      throw error;
    }
  },
});
