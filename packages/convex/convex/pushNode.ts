"use node";
/**
 * Sends push notifications in the Node runtime:
 * - iOS via APNs over HTTP/2 (APNs does not speak HTTP/1.1).
 * - Android via Firebase Cloud Messaging HTTP v1.
 * Disables tokens that APNs or FCM report as unregistered.
 */
import { connect } from "node:http2";
import { v } from "convex/values";
import { internal } from "./_generated/api";
import { action, internalAction, type ActionCtx } from "./_generated/server";
import { apnsConfig, apnsPayload, apnsProviderToken, apnsTopic } from "./lib/apns";
import { fcmConfig, fcmPayload, googleServiceAccessToken } from "./lib/fcm";
import { outboundFetch } from "./lib/outbound";

let cachedApnsToken: { value: string; at: number } | null = null;
let cachedFcmToken: { value: string; at: number } | null = null;

function postHttp2(host: string, path: string, headers: Record<string, string>, body: string) {
  return new Promise<{ status: number; reason: string | null }>((resolve) => {
    const client = connect(`https://${host}`);
    const done = (result: { status: number; reason: string | null }) => {
      client.close();
      resolve(result);
    };
    client.on("error", () => done({ status: 0, reason: "network" }));
    const request = client.request({ ":method": "POST", ":path": path, ...headers });
    let status = 0;
    let data = "";
    request.setTimeout(10_000, () => {
      request.close();
      done({ status: 0, reason: "timeout" });
    });
    request.on("response", (response) => {
      status = Number(response[":status"] ?? 0);
    });
    request.on("data", (chunk) => {
      data += String(chunk);
    });
    request.on("end", () => {
      let reason: string | null = null;
      try {
        reason = data ? ((JSON.parse(data) as { reason?: string }).reason ?? null) : null;
      } catch {
        reason = null;
      }
      done({ status, reason });
    });
    request.on("error", () => done({ status: 0, reason: "network" }));
    request.end(body);
  });
}

const deviceValidator = v.object({
  token: v.string(),
  platform: v.optional(v.union(v.literal("ios"), v.literal("android"))),
  environment: v.union(v.literal("production"), v.literal("sandbox")),
  bundleId: v.optional(v.union(v.string(), v.null())),
});

type SendResult = { status: "sent" | "failed" | "not_configured" | "skipped"; detail: string };

export const sendApns = internalAction({
  args: {
    devices: v.array(deviceValidator),
    title: v.string(),
    body: v.string(),
    href: v.union(v.string(), v.null()),
    notificationId: v.string(),
  },
  handler: async (ctx, args): Promise<SendResult> => await send(ctx, args),
});

/**
 * Sends a test alert to the signed-in person's own devices (Account → Notifications in the app),
 * so they can see that push works and, if not, what APNs/FCM said.
 */
export const sendTest = action({
  args: {},
  handler: async (ctx): Promise<SendResult> => {
    const devices = await ctx.runQuery(internal.push.testTargets, {});
    return await send(ctx, {
      devices,
      title: "Nidus test notification",
      body: "Push notifications reach this device.",
      href: "/inbox",
      notificationId: `test-${Date.now()}`,
    });
  },
});

async function send(
  ctx: ActionCtx,
  args: {
    devices: Array<{
      token: string;
      platform?: "ios" | "android";
      environment: "production" | "sandbox";
      bundleId?: string | null;
    }>;
    title: string;
    body: string;
    href: string | null;
    notificationId: string;
  },
): Promise<SendResult> {
  const apns = apnsConfig();
  const fcm = fcmConfig();
  if (!apns && !fcm) return { status: "not_configured", detail: "push" };
  if (args.devices.length === 0) return { status: "skipped", detail: "no_device" };

  const iosDevices = args.devices.filter((d) => (d.platform ?? "ios") === "ios");
  const androidDevices = args.devices.filter((d) => d.platform === "android");
  const now = Math.floor(Date.now() / 1000);

  let sent = 0;
  let attempted = 0;
  const gone: string[] = [];
  const reasons = new Set<string>();

  if (iosDevices.length > 0 && apns) {
    if (!cachedApnsToken || now - cachedApnsToken.at > 45 * 60) {
      cachedApnsToken = { value: await apnsProviderToken(apns, now), at: now };
    }
    const payload = apnsPayload(args);
    for (const device of iosDevices) {
      attempted += 1;
      const host = device.environment === "sandbox" ? "api.sandbox.push.apple.com" : "api.push.apple.com";
      const result = await postHttp2(
        host,
        `/3/device/${device.token}`,
        {
          authorization: `bearer ${cachedApnsToken.value}`,
          "apns-topic": apnsTopic(apns, device.bundleId),
          "apns-push-type": "alert",
          "apns-priority": "10",
          "apns-collapse-id": args.notificationId.slice(0, 64),
          "content-type": "application/json",
        },
        payload,
      );
      if (result.status === 200) sent += 1;
      else if (result.status === 410 || result.reason === "BadDeviceToken" || result.reason === "Unregistered") gone.push(device.token);
      else reasons.add(result.reason ?? String(result.status));
    }
  }

  if (androidDevices.length > 0 && fcm) {
    try {
      if (!cachedFcmToken || now - cachedFcmToken.at > 45 * 60) {
        cachedFcmToken = {
          value: await googleServiceAccessToken(
            fcm.clientEmail,
            fcm.privateKeyPem,
            "https://www.googleapis.com/auth/firebase.messaging",
            now,
          ),
          at: now,
        };
      }
      const url = `https://fcm.googleapis.com/v1/projects/${encodeURIComponent(fcm.projectId)}/messages:send`;
      for (const device of androidDevices) {
        attempted += 1;
        const response = await outboundFetch(url, {
          method: "POST",
          headers: {
            authorization: `Bearer ${cachedFcmToken.value}`,
            "content-type": "application/json",
          },
          body: fcmPayload(device.token, args),
        });
        if (response.ok) {
          sent += 1;
        } else {
          const json = (await response.json().catch(() => null)) as {
            error?: { status?: string; details?: Array<{ errorCode?: string }> };
          } | null;
          const code =
            json?.error?.details?.find((d) => typeof d.errorCode === "string")?.errorCode ??
            json?.error?.status ??
            String(response.status);
          if (response.status === 404 || code === "UNREGISTERED" || code === "INVALID_ARGUMENT") {
            gone.push(device.token);
          } else {
            reasons.add(code);
          }
        }
      }
    } catch (error) {
      attempted += androidDevices.length;
      reasons.add(error instanceof Error ? error.message : "fcm_error");
    }
  }

  if (gone.length > 0) await ctx.runMutation(internal.push.disableTokens, { tokens: gone });
  if (sent > 0) return { status: "sent", detail: `${sent} device${sent === 1 ? "" : "s"}` };
  if (attempted === 0) return { status: "not_configured", detail: "push" };
  return { status: "failed", detail: gone.length > 0 ? "unregistered" : `rejected: ${[...reasons].join(", ").slice(0, 120)}` };
}
