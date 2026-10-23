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

/** Whether the public company signup form is open. */
export const signupAvailable = query({
  args: {},
  returns: v.object({ enabled: v.boolean() }),
  handler: async (ctx) => {
    if (process.env.ITAM_SIGNUP_ENABLED?.trim() === "true") {
      return { enabled: true };
    }
    const companies = await ctx.db.query("tenants").take(5);
    const customers = companies.filter((company) => company.slug !== "local-preview");
    return { enabled: customers.length === 0 };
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
