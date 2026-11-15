import { validateDemoFeedback } from "@itam/shared";
import { v } from "convex/values";
import { internal } from "./_generated/api";
import { internalAction, internalQuery, mutation, query } from "./_generated/server";
import { requireActor } from "./lib/access";
import { isDemoCompany } from "./lib/company";
import { sendEmail } from "./lib/email/send";
import { layout, NIDUS_BRAND } from "./lib/email/templates";
import { apexUrl } from "./lib/email/tokens";
import { itamError } from "./lib/errors";
import { consumeRateLimits } from "./lib/rateLimit";
import { signupPolicy } from "./lib/tenets";
import { requireReadyOperator } from "./platform";

/**
 * Feedback from visitors leaving the public demo: their email, what they
 * thought, and what they wish it had. Only the demo session can send it.
 * Operators read it on the console's Demo feedback page.
 *
 * Env: ITAM_DEMO_FEEDBACK_EMAIL, else ITAM_BUG_REPORT_EMAIL (both optional),
 * gets an email for each one.
 */

const DAY_MS = 24 * 60 * 60 * 1000;
const PER_EMAIL_PER_DAY = 3;
const ALL_PER_DAY = 300;

const recipient = () => (process.env.ITAM_DEMO_FEEDBACK_EMAIL ?? process.env.ITAM_BUG_REPORT_EMAIL ?? "").trim();

export const submit = mutation({
  args: { email: v.string(), thoughts: v.string(), wish: v.string(), path: v.optional(v.string()) },
  returns: v.null(),
  handler: async (ctx, args) => {
    const actor = await requireActor(ctx);
    if (!isDemoCompany(actor.company)) {
      throw itamError("FORBIDDEN", "Feedback here is for the demo only.");
    }
    const checked = validateDemoFeedback(args);
    if (!checked.ok) {
      throw itamError("BAD_REQUEST", checked.message);
    }
    const { email, thoughts, wish } = checked.value;
    const limited = await consumeRateLimits(
      ctx,
      [
        { key: `demo-feedback:email:${email}`, windowMs: DAY_MS, max: PER_EMAIL_PER_DAY, message: "Thanks, we already have your feedback for today." },
        { key: "demo-feedback:all", windowMs: DAY_MS, max: ALL_PER_DAY, message: "We can't take more feedback today. Email us instead." },
      ],
      1,
    );
    if (!limited.ok) {
      throw itamError("BAD_REQUEST", limited.message);
    }
    const path = (args.path ?? "").replace(/[\u0000-\u001f\u007f]+/g, "").trim().slice(0, 300);
    const feedbackId = await ctx.db.insert("demoFeedback", { email, thoughts, wish, ...(path ? { path } : {}), createdAt: Date.now() });
    if (recipient()) {
      await ctx.scheduler.runAfter(0, internal.demoFeedback.notifyOperators, { feedbackId });
    }
    return null;
  },
});

export const listForOperator = query({
  args: {},
  returns: v.array(
    v.object({
      id: v.id("demoFeedback"),
      email: v.string(),
      thoughts: v.string(),
      wish: v.string(),
      path: v.union(v.string(), v.null()),
      createdAt: v.number(),
    }),
  ),
  handler: async (ctx) => {
    await requireReadyOperator(ctx);
    const rows = await ctx.db.query("demoFeedback").withIndex("by_created").order("desc").take(200);
    return rows.map((row) => ({
      id: row._id,
      email: row.email,
      thoughts: row.thoughts,
      wish: row.wish,
      path: row.path ?? null,
      createdAt: row.createdAt,
    }));
  },
});

export const notifyContext = internalQuery({
  args: { feedbackId: v.id("demoFeedback") },
  handler: async (ctx, args) => {
    const row = await ctx.db.get(args.feedbackId);
    if (!row) return null;
    const policy = await signupPolicy(ctx);
    return { ...row, consoleUrl: `${apexUrl(policy.apexDomain)}/platform/demo-feedback` };
  },
});

export const notifyOperators = internalAction({
  args: { feedbackId: v.id("demoFeedback") },
  handler: async (ctx, args) => {
    const to = recipient();
    if (!to) return null;
    const row = await ctx.runQuery(internal.demoFeedback.notifyContext, args);
    if (!row) return null;
    const facts: Array<[string, string]> = [["From", row.email]];
    if (row.path) facts.push(["Left from", row.path]);
    const rendered = layout(NIDUS_BRAND, {
      subject: `Demo feedback from ${row.email}`,
      preheader: (row.thoughts || row.wish).slice(0, 120),
      heading: "Demo feedback",
      blocks: [
        { kind: "facts", rows: facts },
        ...(row.thoughts ? [{ kind: "p" as const, text: `What they thought: ${row.thoughts}` }] : []),
        ...(row.wish ? [{ kind: "p" as const, text: `What they wish it had: ${row.wish}` }] : []),
        { kind: "button", label: "Open demo feedback", href: row.consoleUrl },
      ],
      footer: { reason: "You got this because this address is set as the demo feedback recipient (ITAM_DEMO_FEEDBACK_EMAIL or ITAM_BUG_REPORT_EMAIL)." },
    });
    const result = await sendEmail({ to, ...rendered, category: "demo_feedback", idempotencyKey: `demo_feedback:${args.feedbackId}` });
    await ctx.runMutation(internal.emails.logEmail, { category: "demo_feedback", to, result });
    return null;
  },
});
