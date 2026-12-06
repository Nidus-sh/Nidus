import { v } from "convex/values";
import { internalMutation, internalQuery } from "./_generated/server";
import {
  boundedAttemptNow,
  cleanAttemptIp,
  commitPasswordAttempt,
  commitTotpAttempt,
  gateForKeys,
  loadPasswordMaterial,
  loadTotpMaterial,
  passwordAttemptKeys,
  recordDirectOperatorPasswordBlock,
  totpAttemptKeys,
} from "./lib/operatorAttempt";
import { operatorBySubject } from "./lib/platformAuth";

const status = v.union(
  v.literal("ok"),
  v.literal("mismatch"),
  v.literal("unavailable"),
  v.literal("locked"),
);

const attemptArgs = {
  email: v.string(),
  clientIp: v.optional(v.string()),
  nowMs: v.optional(v.number()),
};

export const signInGate = internalQuery({
  args: attemptArgs,
  returns: v.object({
    allowed: v.boolean(),
    retryAt: v.union(v.number(), v.null()),
  }),
  handler: async (ctx, args) => {
    return await gateForKeys(
      ctx,
      passwordAttemptKeys(args.email, cleanAttemptIp(args.clientIp)),
      boundedAttemptNow(args.nowMs),
    );
  },
});

export const signInMaterial = internalQuery({
  args: { email: v.string() },
  returns: v.object({
    kind: v.union(v.literal("absent"), v.literal("setup"), v.literal("password")),
    email: v.union(v.string(), v.null()),
    displayName: v.union(v.string(), v.null()),
    setupCodeHash: v.union(v.string(), v.null()),
    betterAuthUserId: v.union(v.string(), v.null()),
  }),
  handler: async (ctx, args) => {
    if (args.email.length > 120) {
      return {
        kind: "absent" as const,
        email: null,
        displayName: null,
        setupCodeHash: null,
        betterAuthUserId: null,
      };
    }
    return await loadPasswordMaterial(ctx, args.email);
  },
});

export const commitPassword = internalMutation({
  args: {
    ...attemptArgs,
    matched: v.boolean(),
    betterAuthUserId: v.optional(v.string()),
  },
  returns: v.object({
    status,
    retryAt: v.union(v.number(), v.null()),
    next: v.union(v.literal("enroll"), v.literal("totp"), v.null()),
    email: v.union(v.string(), v.null()),
  }),
  handler: async (ctx, args) => {
    return await commitPasswordAttempt(ctx, {
      email: args.email,
      clientIp: cleanAttemptIp(args.clientIp),
      matched: args.matched,
      betterAuthUserId: args.betterAuthUserId,
      now: boundedAttemptNow(args.nowMs),
    });
  },
});

export const noteDirectPasswordAttempt = internalMutation({
  args: { email: v.string(), nowMs: v.optional(v.number()) },
  returns: v.object({
    blocked: v.boolean(),
    status,
  }),
  handler: async (ctx, args) => {
    return await recordDirectOperatorPasswordBlock(ctx, args.email, boundedAttemptNow(args.nowMs));
  },
});

const totpPurpose = v.union(v.literal("enroll"), v.literal("verify"), v.literal("replace"));

export const totpGate = internalQuery({
  args: {
    betterAuthUserId: v.string(),
    clientIp: v.optional(v.string()),
    nowMs: v.optional(v.number()),
  },
  returns: v.object({
    allowed: v.boolean(),
    retryAt: v.union(v.number(), v.null()),
  }),
  handler: async (ctx, args) => {
    const operator = await operatorBySubject(ctx, args.betterAuthUserId);
    if (!operator || operator.disabledAt) {
      return { allowed: true, retryAt: null };
    }
    return await gateForKeys(
      ctx,
      totpAttemptKeys(operator._id, cleanAttemptIp(args.clientIp)),
      boundedAttemptNow(args.nowMs),
    );
  },
});

export const totpMaterial = internalQuery({
  args: { betterAuthUserId: v.string(), purpose: totpPurpose },
  returns: v.object({
    pending: v.boolean(),
    secret: v.union(v.string(), v.null()),
  }),
  handler: async (ctx, args) => {
    return await loadTotpMaterial(ctx, args.betterAuthUserId, args.purpose);
  },
});

export const commitTotp = internalMutation({
  args: {
    betterAuthUserId: v.optional(v.string()),
    email: v.optional(v.string()),
    purpose: totpPurpose,
    matched: v.boolean(),
    counter: v.optional(v.number()),
    sessionId: v.optional(v.string()),
    clientIp: v.optional(v.string()),
    nowMs: v.optional(v.number()),
  },
  returns: v.object({
    status,
    retryAt: v.union(v.number(), v.null()),
  }),
  handler: async (ctx, args) => {
    return await commitTotpAttempt(ctx, {
      betterAuthUserId: args.betterAuthUserId,
      email: args.email,
      purpose: args.purpose,
      matched: args.matched,
      counter: args.counter ?? null,
      sessionId: args.sessionId ?? null,
      clientIp: cleanAttemptIp(args.clientIp),
      now: boundedAttemptNow(args.nowMs),
    });
  },
});
