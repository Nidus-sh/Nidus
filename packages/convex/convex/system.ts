import { v } from "convex/values";
import { query } from "./_generated/server";
import { localDevBypassEnabled } from "./lib/localDevBypass";

/** Liveness only. Returns no tenant, asset, or directory data. */
export const health = query({
  args: {},
  handler: async () => {
    return { ok: true as const, service: "itam" as const };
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
