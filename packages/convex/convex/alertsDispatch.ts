import { v } from "convex/values";
import { internal } from "./_generated/api";
import { internalAction } from "./_generated/server";
import { emailOutbound } from "./lib/notifyMode";
import { sendEmail as sendMail } from "./lib/email/send";
import { alertEmail, NIDUS_BRAND, type EmailBrand } from "./lib/email/templates";

export const dispatchDeliveries = internalAction({
  args: { notificationId: v.id("notifications") },
  handler: async (ctx, args) => {
    const bundle = await ctx.runQuery(internal.alerts.deliveryBundle, args);
    if (!bundle) {
      return { updated: 0 };
    }
    let updated = 0;
    for (const delivery of bundle.deliveries) {
      if (delivery.status !== "queued") {
        continue;
      }
      const next =
        delivery.channel === "push"
          ? await ctx.runAction(internal.pushNode.sendApns, {
              devices: bundle.pushDevices,
              title: bundle.title,
              body: bundle.body,
              href: bundle.href,
              notificationId: bundle.notificationId,
            })
          : await sendChannel(bundle, delivery.channel);
      await ctx.runMutation(internal.alerts.recordDelivery, {
        deliveryId: delivery.id,
        status: next.status,
        ...(next.detail ? { detail: next.detail } : {}),
      });
      updated += 1;
    }
    return { updated };
  },
});

async function sendChannel(
  bundle: {
    notificationId: string;
    href: string | null;
    title: string;
    body: string;
    email: string | null;
    brand: EmailBrand | null;
    baseUrl: string | null;
    teamsWebhook: string | null;
  },
  channel: "email" | "teams" | "push",
) {
  if (channel === "email") {
    return await sendEmail(bundle);
  }
  if (channel === "teams") {
    return await sendTeams(bundle);
  }
  // Push goes through pushNode.sendApns (HTTP/2, Node runtime) in dispatchDeliveries.
  return { status: "skipped" as const, detail: "push" };
}

async function sendEmail(bundle: { notificationId: string; title: string; body: string; email: string | null; href: string | null; brand: EmailBrand | null; baseUrl: string | null }) {
  if (!emailOutbound().configured) {
    return { status: "not_configured" as const, detail: "email" };
  }
  if (!bundle.email || !bundle.email.includes("@")) {
    return { status: "skipped" as const, detail: "no_address" };
  }
  const link = bundle.href && bundle.baseUrl ? `${bundle.baseUrl}${bundle.href.startsWith("/") ? "" : "/"}${bundle.href}` : bundle.baseUrl;
  const rendered = alertEmail(bundle.brand ?? NIDUS_BRAND, { title: bundle.title, body: bundle.body, link });
  const result = await sendMail({
    to: bundle.email,
    ...rendered,
    category: "alert",
    idempotencyKey: `alert:${bundle.notificationId}`,
  });
  if (result.status === "sent") {
    return { status: "sent" as const, detail: "accepted" };
  }
  if (result.status === "skipped") {
    return result.reason === "not_configured"
      ? { status: "not_configured" as const, detail: "email" }
      : { status: "skipped" as const, detail: result.reason };
  }
  return { status: "failed" as const, detail: result.reason };
}

async function sendTeams(bundle: { title: string; body: string; teamsWebhook: string | null }) {
  if (!bundle.teamsWebhook) {
    return { status: "not_configured" as const, detail: "teams" };
  }
  try {
    const response = await fetch(bundle.teamsWebhook, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ text: `${bundle.title}\n${bundle.body}` }),
    });
    return response.ok
      ? { status: "sent" as const, detail: "accepted" }
      : { status: "failed" as const, detail: "rejected" };
  } catch {
    return { status: "failed" as const, detail: "network" };
  }
}

