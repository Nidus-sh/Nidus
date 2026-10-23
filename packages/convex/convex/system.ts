import { query } from "./_generated/server";

/** Liveness only. Returns no tenant, asset, or directory data. */
export const health = query({
  args: {},
  handler: async () => {
    return { ok: true as const, service: "itam" as const };
  },
});
