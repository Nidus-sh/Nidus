import { v } from "convex/values";
import { internal } from "./_generated/api";
import { internalAction } from "./_generated/server";
import { emailOutbound } from "./lib/notifyMode";
import { sendEmail as sendMail } from "./lib/email/send";
import { isAlertRuleKey } from "@itam/shared";
import { alertEmail, NIDUS_BRAND, type EmailBrand, type EmailFooter } from "./lib/email/templates";
import { unsubscribeLinks } from "./lib/email/unsubscribe";
import { outboundFetch } from "./lib/outbound";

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
    userId: string;
    ruleKey: string | null;
    companyName: string | null;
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

type EmailBundle = {
  notificationId: string;
  userId: string;
  ruleKey: string | null;
  companyName: string | null;
  title: string;
  body: string;
  email: string | null;
  href: string | null;
  brand: EmailBrand | null;
  baseUrl: string | null;
};

/**
 * Alert rule emails and the digest can be turned off from the email itself.
 * Approvals, scheduled reports and service notices ignore personal settings,
 * so they point to the settings page without an unsubscribe link.
 */
export async function alertEmailExtras(bundle: EmailBundle): Promise<{ footer: EmailFooter; headers?: Record<string, string> }> {
  const company = bundle.companyName ?? "your company";
  if (bundle.ruleKey === "daily_digest") {
    return await unsubscribeLinks({
      userId: bundle.userId,
      list: "digest",
      baseUrl: bundle.baseUrl,
      reason: `You get this digest because it is on in your ${company} notification settings.`,
    });
  }
  if (bundle.ruleKey && isAlertRuleKey(bundle.ruleKey)) {
    return await unsubscribeLinks({
      userId: bundle.userId,
      list: "alerts",
      baseUrl: bundle.baseUrl,
      reason: `You get this because alert emails are on in your ${company} notification settings.`,
    });
  }
  return {
    footer: {
      reason: `You get this because of your role at ${company}.`,
      manageUrl: bundle.baseUrl ? `${bundle.baseUrl}/profile#notifications` : null,
    },
  };
}

async function sendEmail(bundle: EmailBundle) {
  if (!emailOutbound().configured) {
    return { status: "not_configured" as const, detail: "email" };
  }
  if (!bundle.email || !bundle.email.includes("@")) {
    return { status: "skipped" as const, detail: "no_address" };
  }
  const link = alertLink(bundle);
  const extras = await alertEmailExtras(bundle);
  const rendered = alertEmail(bundle.brand ?? NIDUS_BRAND, { title: bundle.title, body: bundle.body, link, footer: extras.footer });
  const result = await sendMail({
    to: bundle.email,
    ...rendered,
    ...(extras.headers ? { headers: extras.headers } : {}),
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

export function teamsCard(bundle: { title: string; body: string; href: string | null; baseUrl: string | null }) {
  const link = alertLink(bundle);
  return {
    type: "message",
    attachments: [
      {
        contentType: "application/vnd.microsoft.card.adaptive",
        contentUrl: null,
        content: {
          $schema: "http://adaptivecards.io/schemas/adaptive-card.json",
          type: "AdaptiveCard",
          version: "1.4",
          msteams: { width: "Full" },
          body: [
            { type: "TextBlock", text: bundle.title, weight: "Bolder", size: "Medium", wrap: true },
            { type: "TextBlock", text: bundle.body, wrap: true },
          ],
          ...(link ? { actions: [{ type: "Action.OpenUrl", title: "Open in Nidus", url: link }] } : {}),
        },
      },
    ],
  };
}

function alertLink(bundle: { href: string | null; baseUrl: string | null }) {
  if (!bundle.baseUrl) {
    return null;
  }
  if (!bundle.href) {
    return bundle.baseUrl;
  }
  return `${bundle.baseUrl}${bundle.href.startsWith("/") ? "" : "/"}${bundle.href}`;
}

/**
 * Workflows webhooks answer 202 with no body. The retired Office 365
 * connector answered 200 with "1", or 200 with an error message.
 */
export function teamsAccepted(status: number, text: string) {
  if (status < 200 || status >= 300) {
    return false;
  }
  const trimmed = text.trim();
  return trimmed === "" || trimmed === "1" || !/error|fail|invalid|throttl/i.test(trimmed);
}

async function sendTeams(bundle: { title: string; body: string; href: string | null; baseUrl: string | null; teamsWebhook: string | null }) {
  if (!bundle.teamsWebhook) {
    return { status: "not_configured" as const, detail: "teams" };
  }
  try {
    const response = await outboundFetch(bundle.teamsWebhook, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(teamsCard(bundle)),
    });
    const text = await response.text().catch(() => "");
    return teamsAccepted(response.status, text)
      ? { status: "sent" as const, detail: "accepted" }
      : { status: "failed" as const, detail: `rejected_${response.status}` };
  } catch {
    return { status: "failed" as const, detail: "network" };
  }
}
