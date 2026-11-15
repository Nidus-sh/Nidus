import { v } from "convex/values";
import { internalMutation } from "./_generated/server";
import { isSealed, sealSecret, secretsKeyConfigured } from "./lib/secretBox";

const BATCH = 100;

const tables = v.union(
  v.literal("integrationConfigs"),
  v.literal("aiSettings"),
  v.literal("platformOperators"),
  v.literal("companyCredentials"),
  v.literal("ownerRecovery"),
  v.literal("webhookEndpoints"),
);

/**
 * Seals secrets stored before ITAM_SECRETS_KEY was set. Run once per table
 * after setting the key, repeating with the returned cursor until `done`:
 *
 *   npx convex run secrets:encryptExisting '{"table":"integrationConfigs"}'
 *
 * Already-sealed values are left alone, so it is safe to run again.
 */
export const encryptExisting = internalMutation({
  args: { table: tables, cursor: v.optional(v.union(v.string(), v.null())) },
  returns: v.object({ sealed: v.number(), done: v.boolean(), cursor: v.union(v.string(), v.null()) }),
  handler: async (ctx, args) => {
    if (!secretsKeyConfigured()) {
      throw new Error("Set ITAM_SECRETS_KEY on this deployment first.");
    }
    const page = await ctx.db.query(args.table).paginate({ numItems: BATCH, cursor: args.cursor ?? null });
    let sealed = 0;
    for (const row of page.page) {
      const patch: Record<string, string> = {};
      if (args.table === "integrationConfigs") {
        const value = (row as { secretValue?: string }).secretValue;
        if (value && !isSealed(value)) patch.secretValue = sealSecret(value, "integration");
      } else if (args.table === "webhookEndpoints") {
        const value = (row as { secret?: string }).secret;
        if (value && !isSealed(value)) patch.secret = sealSecret(value, "integration");
      } else if (args.table === "aiSettings") {
        const value = (row as { apiKey?: string }).apiKey;
        if (value && !isSealed(value)) patch.apiKey = sealSecret(value, "ai_key");
      } else {
        const value = (row as { totpSecret?: string }).totpSecret;
        if (value && !isSealed(value)) patch.totpSecret = sealSecret(value, "totp");
      }
      if (Object.keys(patch).length > 0) {
        await ctx.db.patch(row._id, patch as never);
        sealed += 1;
      }
    }
    return { sealed, done: page.isDone, cursor: page.isDone ? null : page.continueCursor };
  },
});
