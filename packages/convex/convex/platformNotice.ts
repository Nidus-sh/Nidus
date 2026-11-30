import { v } from "convex/values";
import { api } from "./_generated/api";
import { action } from "./_generated/server";
import { emailOutbound } from "./lib/notifyMode";
import { outboundFetch } from "./lib/outbound";

/** Sends the reset notice when outbound email is configured. No secret is included. */
export const emailOwnerRecoveryReset = action({
  args: { slug: v.string() },
  handler: async (ctx, args): Promise<{ emailed: boolean }> => {
    const detail = await ctx.runQuery(api.platformConsole.companyDetail, { slug: args.slug });
    const outbound = emailOutbound();
    const email = detail.owner?.email;
    if (!email || !outbound.configured) {
      return { emailed: false };
    }
    const response = await outboundFetch(outbound.url, {
      method: "POST",
      headers: {
        authorization: `Bearer ${outbound.apiKey}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({
        from: outbound.from,
        to: email,
        subject: `Owner recovery was reset for ${detail.name}`,
        text: `Owner recovery for ${detail.name} was reset by a platform operator. Sign in with Microsoft and open Administration, then Owner recovery, to enroll again. This message does not include a password or a verification secret.`,
      }),
    });
    return { emailed: response.ok };
  },
});
