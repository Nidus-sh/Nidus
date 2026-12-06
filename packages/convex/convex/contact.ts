import {
  CONTACT_GLOBAL_LIMIT,
  CONTACT_PER_EMAIL_LIMIT,
  CONTACT_WINDOW_MS,
  bytesToBase64Url,
  validateContact,
} from "@itam/shared";
import { v } from "convex/values";
import { internalMutation, query } from "./_generated/server";
import { itamError } from "./lib/errors";
import { requireReadyOperator } from "./platform";

const LIST_MAX = 50;
const ERROR_MAX = 200;

function newDeliveryToken() {
  const bytes = new Uint8Array(24);
  crypto.getRandomValues(bytes);
  return bytesToBase64Url(bytes);
}

/**
 * Stores one contact form submission. Internal: only the `/contact/submit`
 * HTTP route runs it, and that route accepts only requests carrying the web
 * Worker's proof, so the Worker's per-IP limit and honeypot cannot be skipped.
 * It still validates everything and caps submissions per address and
 * site-wide per hour.
 */
export const submit = internalMutation({
  args: {
    name: v.string(),
    email: v.string(),
    company: v.string(),
    teamSize: v.optional(v.string()),
    message: v.optional(v.string()),
    ssoInterest: v.optional(v.boolean()),
  },
  handler: async (ctx, args) => {
    const checked = validateContact(args);
    if (!checked.ok) {
      throw itamError("BAD_REQUEST", checked.message);
    }
    const now = Date.now();
    const since = now - CONTACT_WINDOW_MS;
    const mine = await ctx.db
      .query("contactSubmissions")
      .withIndex("by_email_and_created", (q) => q.eq("email", checked.value.email).gt("createdAt", since))
      .take(CONTACT_PER_EMAIL_LIMIT);
    if (mine.length >= CONTACT_PER_EMAIL_LIMIT) {
      throw itamError("BAD_REQUEST", "You have sent several messages recently. Please try again in an hour.");
    }
    const recent = await ctx.db
      .query("contactSubmissions")
      .withIndex("by_created", (q) => q.gt("createdAt", since))
      .take(CONTACT_GLOBAL_LIMIT);
    if (recent.length >= CONTACT_GLOBAL_LIMIT) {
      throw itamError("BAD_REQUEST", "We are receiving a lot of messages right now. Please try again later.");
    }
    const deliveryToken = newDeliveryToken();
    const id = await ctx.db.insert("contactSubmissions", {
      ...checked.value,
      createdAt: now,
      emailStatus: "pending",
      deliveryToken,
    });
    return { id, deliveryToken };
  },
});

/**
 * Records whether the notification email went out. Only the holder of the
 * row's one-time token can call it, and only once.
 */
export const recordDelivery = internalMutation({
  args: {
    id: v.string(),
    deliveryToken: v.string(),
    sent: v.boolean(),
    error: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const id = ctx.db.normalizeId("contactSubmissions", args.id);
    const row = id ? await ctx.db.get(id) : null;
    if (!id) {
      return { updated: false };
    }
    if (!row || !row.deliveryToken || row.deliveryToken !== args.deliveryToken || row.emailStatus !== "pending") {
      return { updated: false };
    }
    await ctx.db.patch(id, {
      emailStatus: args.sent ? "sent" : "failed",
      emailError: args.sent ? undefined : (args.error ?? "Unknown error").slice(0, ERROR_MAX),
      deliveryToken: undefined,
    });
    return { updated: true };
  },
});

/** Newest contact form submissions, for the platform operator console. */
export const listForOperator = query({
  args: {},
  handler: async (ctx) => {
    await requireReadyOperator(ctx);
    const rows = await ctx.db.query("contactSubmissions").withIndex("by_created").order("desc").take(LIST_MAX + 1);
    return {
      capped: rows.length > LIST_MAX,
      submissions: rows.slice(0, LIST_MAX).map((row) => ({
        id: row._id,
        name: row.name,
        email: row.email,
        company: row.company,
        teamSize: row.teamSize,
        message: row.message,
        ssoInterest: row.ssoInterest,
        createdAt: row.createdAt,
        emailStatus: row.emailStatus,
        emailError: row.emailError ?? null,
      })),
    };
  },
});
