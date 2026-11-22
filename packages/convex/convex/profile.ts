import { v } from "convex/values";
import { normalizeHexColor } from "@itam/shared";
import { itamError } from "./lib/errors";
import { mutation } from "./_generated/server";
import { requireActor } from "./lib/access";
import { changeUserDisplayName } from "./lib/displayName";
import { isDemoSession } from "./lib/company";

/**
 * The signed-in company user changes their own display name. Any active user
 * may do this, with or without a role permission. `null` goes back to the
 * Microsoft Entra name for directory users.
 */
export const updateMyDisplayName = mutation({
  args: { displayName: v.union(v.string(), v.null()) },
  handler: async (ctx, args) => {
    const actor = await requireActor(ctx);
    if (isDemoSession(actor.company, actor.user)) {
      throw itamError("FORBIDDEN", "Everyone in the demo shares this account, so its name stays as it is.");
    }
    return await changeUserDisplayName(ctx, actor.user, args.displayName, { kind: "self", userId: actor.user._id });
  },
});

function overrideColor(value: string | null) {
  if (value === null) {
    return undefined;
  }
  const hex = normalizeHexColor(value);
  if (!hex) {
    throw itamError("BAD_REQUEST", "Colors must be hex values like #1f6feb.");
  }
  return hex;
}

/**
 * The signed-in company user sets their own dashboard colors. `null` for a
 * color follows the company branding; both `null` resets to the company
 * default. Only ever touches the caller's own row; no permission needed.
 */
export const setMyAppearance = mutation({
  args: { primaryColor: v.union(v.string(), v.null()), accentColor: v.union(v.string(), v.null()) },
  handler: async (ctx, args) => {
    const actor = await requireActor(ctx);
    const primaryColor = overrideColor(args.primaryColor);
    const accentColor = overrideColor(args.accentColor);
    const existing = await ctx.db
      .query("userAppearance")
      .withIndex("by_user", (q) => q.eq("userId", actor.user._id))
      .unique();
    if (!primaryColor && !accentColor) {
      if (existing) {
        await ctx.db.delete(existing._id);
      }
      return null;
    }
    const row = { tenantId: actor.user.tenantId, userId: actor.user._id, primaryColor, accentColor, updatedAt: Date.now() };
    if (existing) {
      await ctx.db.replace(existing._id, row);
    } else {
      await ctx.db.insert("userAppearance", row);
    }
    return { primaryColor: primaryColor ?? null, accentColor: accentColor ?? null };
  },
});
