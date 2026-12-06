import { v } from "convex/values";
import { internalMutation } from "./_generated/server";
import { isCurrentlySealed, isSealed, openSecret, sealSecret, secretsKeyConfigured, type SecretPurpose } from "./lib/secretBox";

const BATCH = 100;

const tables = v.union(
  v.literal("integrationConfigs"),
  v.literal("aiSettings"),
  v.literal("platformOperators"),
  v.literal("companyCredentials"),
  v.literal("ownerRecovery"),
  v.literal("webhookEndpoints"),
);

/** The value sealed in the current format, or null when it already is. */
function upgraded(value: string | undefined, purpose: SecretPurpose, scope: string): string | null {
  if (!value || isCurrentlySealed(value)) {
    return null;
  }
  const plain = isSealed(value) ? openSecret(value, purpose, scope) : value;
  return sealSecret(plain, purpose, scope);
}

/**
 * Seals secrets stored before ITAM_SECRETS_KEY was set, and rewrites `enc:v1:`
 * values as `enc:v2:` (bound to the company). Run once per table after
 * setting the key or deploying a new format, repeating with the returned
 * cursor until `done`:
 *
 *   npx convex run secrets:encryptExisting '{"table":"integrationConfigs"}'
 *
 * Values already in the current format are left alone, so it is safe to run again.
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
      const scope = args.table === "platformOperators" ? "platform" : (row as { tenantId: string }).tenantId;
      const patch: Record<string, string> = {};
      if (args.table === "integrationConfigs") {
        const next = upgraded((row as { secretValue?: string }).secretValue, "integration", scope);
        if (next) patch.secretValue = next;
      } else if (args.table === "webhookEndpoints") {
        const next = upgraded((row as { secret?: string }).secret, "integration", scope);
        if (next) patch.secret = next;
      } else if (args.table === "aiSettings") {
        const next = upgraded((row as { apiKey?: string }).apiKey, "ai_key", scope);
        if (next) patch.apiKey = next;
      } else {
        const next = upgraded((row as { totpSecret?: string }).totpSecret, "totp", scope);
        if (next) patch.totpSecret = next;
      }
      if (Object.keys(patch).length > 0) {
        await ctx.db.patch(row._id, patch as never);
        sealed += 1;
      }
    }
    return { sealed, done: page.isDone, cursor: page.isDone ? null : page.continueCursor };
  },
});
