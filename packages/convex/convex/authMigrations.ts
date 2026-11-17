import { v } from "convex/values";
import { components, internal } from "./_generated/api";
import { internalAction, internalQuery } from "./_generated/server";

/**
 * Better Auth 1.7 stores the Microsoft account id as the Entra object id (`oid`),
 * not the pairwise `sub` that 1.6 stored. Nidus already keeps the `oid` on each
 * user (`users.entraObjectId`), so existing Microsoft account rows are rewritten
 * to it. Without this, the next Microsoft sign-in would not find its account.
 *
 * Run once per deployment, right after the Convex deploy and before sign-in
 * opens: `npx convex run authMigrations:migrateMicrosoftAccountIds '{"dryRun":true}'`
 * (then `{"dryRun":false}`). Re-running is safe; rows already on the `oid` are skipped.
 */
export function microsoftAccountFix(accountId: string, entraObjectId: string): "update" | "already" {
  return accountId === entraObjectId ? "already" : "update";
}

export const usersWithEntraPage = internalQuery({
  args: { cursor: v.union(v.string(), v.null()) },
  handler: async (ctx, args) => {
    const page = await ctx.db.query("users").paginate({ numItems: 100, cursor: args.cursor });
    return {
      rows: page.page.flatMap((row) =>
        row.entraObjectId ? [{ betterAuthUserId: row.betterAuthUserId, entraObjectId: row.entraObjectId }] : [],
      ),
      continueCursor: page.continueCursor,
      isDone: page.isDone,
    };
  },
});

export const migrateMicrosoftAccountIds = internalAction({
  args: { dryRun: v.boolean() },
  handler: async (ctx, args) => {
    const counts = { scanned: 0, updated: 0, already: 0, noAccount: 0 };
    let cursor: string | null = null;
    for (;;) {
      const page: {
        rows: Array<{ betterAuthUserId: string; entraObjectId: string }>;
        continueCursor: string;
        isDone: boolean;
      } = await ctx.runQuery(internal.authMigrations.usersWithEntraPage, { cursor });
      for (const row of page.rows) {
        counts.scanned += 1;
        const account = (await ctx.runQuery(components.betterAuth.adapter.findOne, {
          model: "account",
          where: [
            { field: "userId", operator: "eq", value: row.betterAuthUserId },
            { field: "providerId", operator: "eq", value: "microsoft" },
          ],
        })) as { _id: string; accountId: string } | null;
        if (!account) {
          counts.noAccount += 1;
          continue;
        }
        if (microsoftAccountFix(account.accountId, row.entraObjectId) === "already") {
          counts.already += 1;
          continue;
        }
        if (!args.dryRun) {
          await ctx.runMutation(components.betterAuth.adapter.updateOne, {
            input: {
              model: "account",
              where: [{ field: "_id", operator: "eq", value: account._id }],
              update: { accountId: row.entraObjectId },
            },
          });
        }
        counts.updated += 1;
      }
      if (page.isDone) {
        break;
      }
      cursor = page.continueCursor;
    }
    return { dryRun: args.dryRun, ...counts };
  },
});
