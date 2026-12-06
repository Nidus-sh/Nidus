/**
 * Error codes (NX-XXXXXXXX). The app never shows the backend's own wording:
 * an unexpected failure shows the action's plain failure text and a code
 * (shared errors.ts). The browser reports each code here once; operators
 * search for it on the platform console's Errors page.
 *
 * `report` is public and works signed out (a failure on the sign-in page has
 * a code too), so every field is length-capped and a code is stored once
 * (later reports only count). New rows are rationed per minute in separate
 * budgets: signed-out reports share ANON_PER_MINUTE, each signed-in person gets
 * PER_USER_PER_MINUTE, and signed-in reports together get REPORTS_PER_MINUTE.
 * A signed-out flood therefore cannot crowd out reports from real users. Company and person come from the session, never from
 * the report. Rows are kept for RETENTION_MS.
 */

import { ERROR_CODE_PATTERN, normalizeErrorCode, stripBackendWording } from "@itam/shared";
import { v } from "convex/values";
import type { Doc } from "./_generated/dataModel";
import { internalMutation, mutation, query, type QueryCtx } from "./_generated/server";
import { internal } from "./_generated/api";
import { loadAccess } from "./lib/access";
import { companyBySlugUnsafe, requireReadyOperator } from "./platform";

const REPORTS_PER_MINUTE = 120;
const ANON_PER_MINUTE = 20;
const PER_USER_PER_MINUTE = 20;
const RETENTION_MS = 30 * 24 * 60 * 60 * 1000;
const SCAN = 2000;
const PAGE_SIZE = 25;

const clip = (value: string | undefined, max: number) => {
  const text = (value ?? "").replace(/[\u0000-\u001f\u007f]+/g, " ").trim();
  return text ? text.slice(0, max) : undefined;
};

export const report = mutation({
  args: {
    code: v.string(),
    requestId: v.optional(v.string()),
    functionName: v.optional(v.string()),
    functionKind: v.optional(v.string()),
    detail: v.optional(v.string()),
    shown: v.optional(v.string()),
    path: v.optional(v.string()),
    host: v.optional(v.string()),
    userAgent: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    if (!ERROR_CODE_PATTERN.test(args.code)) return null;
    const now = Date.now();
    const existing = await ctx.db
      .query("clientErrors")
      .withIndex("by_code", (q) => q.eq("code", args.code))
      .first();
    if (existing) {
      await ctx.db.patch(existing._id, { count: Math.min(existing.count + 1, 1_000_000), lastSeenAt: now });
      return null;
    }
    let access = null;
    try {
      access = await loadAccess(ctx);
    } catch {
      access = null;
    }
    const user = access?.user ?? null;
    const recent = await ctx.db
      .query("clientErrors")
      .withIndex("by_created", (q) => q.gte("createdAt", now - 60_000))
      .take(REPORTS_PER_MINUTE + ANON_PER_MINUTE);
    if (user) {
      const signedIn = recent.filter((row) => row.userId !== undefined);
      if (signedIn.length >= REPORTS_PER_MINUTE) return null;
      if (signedIn.filter((row) => row.userId === user._id).length >= PER_USER_PER_MINUTE) return null;
    } else if (recent.filter((row) => row.userId === undefined).length >= ANON_PER_MINUTE) {
      return null;
    }
    await ctx.db.insert("clientErrors", {
      code: args.code,
      ...(user ? { tenantId: user.tenantId, userId: user._id } : {}),
      requestId: clip(args.requestId, 64),
      functionName: clip(args.functionName, 120),
      functionKind: clip(args.functionKind, 2),
      detail: clip(args.detail ? stripBackendWording(args.detail) : undefined, 1000),
      shown: clip(args.shown, 300),
      path: clip(args.path, 300),
      host: clip(args.host?.toLowerCase(), 120),
      userAgent: clip(args.userAgent, 300),
      count: 1,
      createdAt: now,
      lastSeenAt: now,
    });
    return null;
  },
});

/** Daily: drop codes older than the retention window. */
export const prune = internalMutation({
  args: {},
  handler: async (ctx) => {
    const old = await ctx.db
      .query("clientErrors")
      .withIndex("by_created", (q) => q.lt("createdAt", Date.now() - RETENTION_MS))
      .take(500);
    for (const row of old) await ctx.db.delete(row._id);
    if (old.length === 500) await ctx.scheduler.runAfter(0, internal.clientErrors.prune, {});
    return { deleted: old.length };
  },
});

/* ------------------------------ operator console ----------------------------- */

async function present(ctx: QueryCtx, row: Doc<"clientErrors">) {
  const company = row.tenantId ? await ctx.db.get(row.tenantId) : null;
  const user = row.userId ? await ctx.db.get(row.userId) : null;
  return {
    code: row.code,
    functionName: row.functionName ?? null,
    functionKind: row.functionKind ?? null,
    requestId: row.requestId ?? null,
    detail: row.detail ?? null,
    shown: row.shown ?? null,
    path: row.path ?? null,
    host: row.host ?? null,
    userAgent: row.userAgent ?? null,
    company: company ? { slug: company.slug, name: company.name } : null,
    user: user ? { name: user.displayName, email: user.email ?? null } : null,
    count: row.count,
    createdAt: row.createdAt,
    lastSeenAt: row.lastSeenAt,
  };
}

function matches(row: Doc<"clientErrors">, needle: string, companyId: string | null) {
  if (companyId && row.tenantId === companyId) return true;
  return [row.code, row.requestId, row.functionName, row.detail, row.shown, row.path, row.host]
    .some((value) => value?.toLowerCase().includes(needle));
}

/**
 * Newest first. The search finds an exact code (`NX-6C3B0F2A`, with or
 * without `NX-`) by index; anything else is matched against the request ID,
 * function, message, page and host of recent codes, or a company slug.
 */
export const list = query({
  args: { search: v.optional(v.string()), page: v.optional(v.number()) },
  handler: async (ctx, args) => {
    await requireReadyOperator(ctx);
    const search = args.search?.trim() ?? "";
    const page = Math.max(1, Math.floor(args.page ?? 1));
    const code = search ? normalizeErrorCode(search) : null;
    if (code) {
      const row = await ctx.db
        .query("clientErrors")
        .withIndex("by_code", (q) => q.eq("code", code))
        .first();
      if (row) {
        return { errors: [await present(ctx, row)], total: 1, page: 1, pageSize: PAGE_SIZE, capped: false, exact: true };
      }
    }
    const needle = search.toLowerCase();
    const company = search && /^[a-z0-9-]+$/i.test(search) ? await companyBySlugUnsafe(ctx, search) : null;
    const scanned = await ctx.db.query("clientErrors").withIndex("by_created").order("desc").take(SCAN);
    const hits = needle ? scanned.filter((row) => matches(row, needle, company?._id ?? null)) : scanned;
    const slice = hits.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);
    const errors = [];
    for (const row of slice) errors.push(await present(ctx, row));
    return { errors, total: hits.length, page, pageSize: PAGE_SIZE, capped: scanned.length === SCAN, exact: false };
  },
});

/** One code, for its own page. */
export const get = query({
  args: { code: v.string() },
  handler: async (ctx, args) => {
    await requireReadyOperator(ctx);
    const code = normalizeErrorCode(args.code);
    if (!code) return null;
    const row = await ctx.db
      .query("clientErrors")
      .withIndex("by_code", (q) => q.eq("code", code))
      .first();
    return row ? await present(ctx, row) : null;
  },
});

/* ------------------------------ security events ------------------------------ */

/**
 * Audit actions that matter for account security, across every company and
 * the operator console: lockouts, two-step and passkey changes, session
 * revocations, owner recovery. Shown on the operator Errors page.
 */
export const SECURITY_ACTIONS: Record<string, string> = {
  "auth.company_sign_in_locked": "Company sign-in slowed after failed attempts",
  "platform.sign_in_locked": "Operator sign-in slowed after failed attempts",
  "owner.recovery_locked": "Owner recovery slowed after failed attempts",
  "auth.company_totp_enabled": "Two-step verification turned on",
  "auth.company_totp_disabled": "Two-step verification turned off",
  "auth.company_recovery_codes_regenerated": "New recovery codes made",
  "auth.company_passkey_added": "Passkey added",
  "auth.company_passkey_removed": "Passkey removed",
  "auth.sessions_revoked": "Sessions ended after a credential change",
  "auth.other_sessions_ended": "Signed out of other devices",
  "auth.password_reset_unverified": "Password reset for an unverified email",
  "platform.totp_enrolled": "Operator verification app added",
  "platform.totp_reset": "Operator verification app replaced",
  "platform.passkey_enrolled": "Operator passkey added",
  "platform.passkey_revoked": "Operator passkey removed",
  "platform.other_sessions_ended": "Operator signed out of other sessions",
  "platform.operator_revoked": "Operator revoked",
  "platform.owner_recovery_reset": "Owner recovery reset by an operator",
  "owner.recovery_enrolled": "Owner recovery set up",
  "owner.recovery_disabled": "Owner recovery turned off",
};

const SECURITY_PER_ACTION = 25;
const SECURITY_LIMIT = 50;

export const securityEvents = query({
  args: {},
  handler: async (ctx) => {
    await requireReadyOperator(ctx);
    const rows: Doc<"auditEvents">[] = [];
    for (const action of Object.keys(SECURITY_ACTIONS)) {
      rows.push(
        ...(await ctx.db
          .query("auditEvents")
          .withIndex("by_action", (q) => q.eq("action", action))
          .order("desc")
          .take(SECURITY_PER_ACTION)),
      );
    }
    rows.sort((left, right) => right.createdAt - left.createdAt);
    const events = [];
    for (const row of rows.slice(0, SECURITY_LIMIT)) {
      const company = row.tenantId ? await ctx.db.get(row.tenantId) : null;
      const userId = row.entityTable === "users" ? ctx.db.normalizeId("users", row.entityId) : null;
      const user = userId ? await ctx.db.get(userId) : row.actorUserId ? await ctx.db.get(row.actorUserId) : null;
      const operator = row.actorOperatorId ? await ctx.db.get(row.actorOperatorId) : null;
      events.push({
        id: row._id,
        action: row.action,
        label: SECURITY_ACTIONS[row.action] ?? row.action,
        createdAt: row.createdAt,
        company: company ? { slug: company.slug, name: company.name } : null,
        who: user ? user.displayName : operator ? operator.email : null,
      });
    }
    return { events };
  },
});
