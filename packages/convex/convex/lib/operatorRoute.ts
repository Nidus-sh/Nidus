import { internal } from "../_generated/api";
import type { MutationCtx } from "../_generated/server";
import { recordDirectOperatorPasswordBlock } from "./operatorAttempt";
import { localDevOperatorAllowed } from "./localDevBypass";
import { isEmailSignInPath, normalizeOperatorEmail } from "./platformAuth";

function hasRunMutation(ctx: unknown): ctx is {
  runMutation: (ref: unknown, args: unknown) => Promise<{ blocked: boolean }>;
} {
  return Boolean(
    ctx &&
      typeof ctx === "object" &&
      "runMutation" in ctx &&
      typeof (ctx as { runMutation?: unknown }).runMutation === "function",
  );
}

function hasDb(ctx: unknown): ctx is MutationCtx {
  return Boolean(
    ctx &&
      typeof ctx === "object" &&
      "db" in ctx &&
      (ctx as { db?: { query?: unknown; patch?: unknown } }).db &&
      typeof (ctx as { db?: { patch?: unknown } }).db?.patch === "function",
  );
}

/**
 * Better Auth `/sign-in/email` throws on a bad password, and a thrown mutation
 * rolls back any attempt window written in that same transaction. Active
 * operators are rejected on that route. The operator HTTP route verifies the
 * password and commits the window in its own mutation.
 */
export async function blockOperatorPasswordRoute(ctx: unknown, path: string, email: unknown) {
  if (!isEmailSignInPath(path)) {
    return null;
  }
  const normalized = normalizeOperatorEmail(email);
  if (!normalized) {
    return null;
  }
  // Localhost bypass only: the fixed local operator signs in on the plain email route.
  if (localDevOperatorAllowed(normalized)) {
    return null;
  }
  if (hasRunMutation(ctx)) {
    const result = await ctx.runMutation(internal.operatorSignIn.noteDirectPasswordAttempt, { email: normalized });
    return result.blocked ? "Operator sign-in failed." : null;
  }
  if (hasDb(ctx)) {
    const result = await recordDirectOperatorPasswordBlock(ctx, normalized, Date.now());
    return result.blocked ? "Operator sign-in failed." : null;
  }
  return null;
}
