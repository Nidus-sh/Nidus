import { v } from "convex/values";
import { mutation } from "./_generated/server";
import { requireActor } from "./lib/access";
import { changeUserDisplayName } from "./lib/displayName";

/**
 * The signed-in company user changes their own display name. Any active user
 * may do this, with or without a role permission. `null` goes back to the
 * Microsoft Entra name for directory users.
 */
export const updateMyDisplayName = mutation({
  args: { displayName: v.union(v.string(), v.null()) },
  handler: async (ctx, args) => {
    const actor = await requireActor(ctx);
    return await changeUserDisplayName(ctx, actor.user, args.displayName, { kind: "self", userId: actor.user._id });
  },
});
