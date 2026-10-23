import { resolveRequestHost } from "@itam/shared";
import { v } from "convex/values";
import { query } from "./_generated/server";
import { localDevBypassEnabled } from "./lib/localDevBypass";
import { signupPolicy } from "./lib/tenets";

/** Liveness only. Returns no tenant, asset, or directory data. */
export const health = query({
  args: {},
  handler: async () => {
    return { ok: true as const, service: "itam" as const };
  },
});

/** Whether the public company signup form is open, and which apex a subdomain uses. */
export const signupAvailable = query({
  args: {},
  returns: v.object({ enabled: v.boolean(), apexDomain: v.string() }),
  handler: async (ctx) => {
    const policy = await signupPolicy(ctx);
    return { enabled: policy.enabled, apexDomain: policy.apexDomain };
  },
});

/** Map a Host header to the marketing site, the operator console, or a company. No tenant data. */
export const resolveHost = query({
  args: { host: v.string() },
  returns: v.object({
    kind: v.union(v.literal("apex"), v.literal("platform"), v.literal("company"), v.literal("ignored")),
    slug: v.union(v.string(), v.null()),
  }),
  handler: async (ctx, args) => {
    const policy = await signupPolicy(ctx);
    const resolved = resolveRequestHost(args.host, policy.apexDomain);
    return {
      kind: resolved.kind,
      slug: resolved.kind === "company" ? resolved.slug : null,
    };
  },
});

/** Whether the sign-in page may offer the localhost preview admin. No secrets. */
export const localDevBypass = query({
  args: {},
  returns: v.object({ enabled: v.boolean() }),
  handler: async () => {
    return { enabled: localDevBypassEnabled() };
  },
});
