"use node";
/**
 * Sends APNs requests over HTTP/2 (APNs does not speak HTTP/1.1), so this runs
 * in the Node runtime. Returns which tokens APNs says are gone.
 */
import { connect } from "node:http2";
import { v } from "convex/values";
import { internal } from "./_generated/api";
import { internalAction } from "./_generated/server";
import { apnsConfig, apnsPayload, apnsProviderToken } from "./lib/apns";

let cachedToken: { value: string; at: number } | null = null;

function post(host: string, path: string, headers: Record<string, string>, body: string) {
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

export const sendApns = internalAction({
  args: {
    devices: v.array(v.object({ token: v.string(), environment: v.union(v.literal("production"), v.literal("sandbox")) })),
    title: v.string(),
    body: v.string(),
    href: v.union(v.string(), v.null()),
    notificationId: v.string(),
  },
  handler: async (ctx, args): Promise<{ status: "sent" | "failed" | "not_configured" | "skipped"; detail: string }> => {
    const config = apnsConfig();
    if (!config) return { status: "not_configured", detail: "push" };
    if (args.devices.length === 0) return { status: "skipped", detail: "no_device" };
    const now = Math.floor(Date.now() / 1000);
    if (!cachedToken || now - cachedToken.at > 45 * 60) {
      cachedToken = { value: await apnsProviderToken(config, now), at: now };
    }
    const payload = apnsPayload(args);
    let sent = 0;
    const gone: string[] = [];
    for (const device of args.devices) {
      const host = device.environment === "sandbox" ? "api.sandbox.push.apple.com" : "api.push.apple.com";
      const result = await post(
        host,
        `/3/device/${device.token}`,
        {
          authorization: `bearer ${cachedToken.value}`,
          "apns-topic": config.bundleId,
          "apns-push-type": "alert",
          "apns-priority": "10",
          "apns-collapse-id": args.notificationId.slice(0, 64),
          "content-type": "application/json",
        },
        payload,
      );
      if (result.status === 200) sent += 1;
      else if (result.status === 410 || result.reason === "BadDeviceToken" || result.reason === "Unregistered") gone.push(device.token);
    }
    if (gone.length > 0) await ctx.runMutation(internal.push.disableTokens, { tokens: gone });
    return sent > 0 ? { status: "sent", detail: `${sent} device${sent === 1 ? "" : "s"}` } : { status: "failed", detail: gone.length > 0 ? "unregistered" : "rejected" };
  },
});
