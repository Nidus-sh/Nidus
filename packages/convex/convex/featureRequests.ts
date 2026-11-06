import { v } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel";
import { mutation, query, type MutationCtx, type QueryCtx } from "./_generated/server";
import { requirePermission } from "./lib/access";
import { writeAudit } from "./lib/audit";
import { itamError } from "./lib/errors";
import {
  featureSearchText,
  featureSimilarity,
  featureTokens,
  MERGE_THRESHOLD,
  SUGGEST_THRESHOLD,
} from "./lib/featureSimilarity";
import { requireReadyOperator } from "./platform";

/**
 * Feature requests: company admins ask, platform operators triage.
 *
 * Requests are shared across companies so demand adds up: submitting a
 * request close to an existing one adds this company's vote to it instead of
 * creating a duplicate. Another company's wording is never shown to a company
 * (only the title, status, vote count, and the operator note).
 */

type Ctx = QueryCtx | MutationCtx;

const TITLE_MIN = 4;
const TITLE_MAX = 120;
const DESCRIPTION_MAX = 2000;
const NOTE_MAX = 500;
const DAILY_NEW_PER_COMPANY = 10;
const SEARCH_TERMS = 16;

const status = v.union(
  v.literal("open"),
  v.literal("planned"),
  v.literal("in_progress"),
  v.literal("shipped"),
  v.literal("declined"),
  v.literal("merged"),
);
type Status = Doc<"featureRequests">["status"];

/** Votes can still land on these; shipped, declined and merged requests are closed. */
const VOTABLE: ReadonlySet<Status> = new Set(["open", "planned", "in_progress"]);

function cleanTitle(value: string) {
  const title = value.trim().replace(/\s+/g, " ");
  if (title.length < TITLE_MIN || title.length > TITLE_MAX) {
    throw itamError("BAD_REQUEST", `Title must be ${TITLE_MIN}–${TITLE_MAX} characters.`);
  }
  if (featureTokens(title).size === 0) {
    throw itamError("BAD_REQUEST", "Describe the feature in a few words.");
  }
  return title;
}

function cleanText(value: string | undefined | null, max: number, label: string) {
  const text = (value ?? "").trim();
  if (text.length > max) {
    throw itamError("BAD_REQUEST", `${label} must be ${max} characters or fewer.`);
  }
  return text;
}

/** Search-index candidates, scored, best first. Merged requests never match. */
async function similarRequests(ctx: Ctx, title: string, description: string) {
  const terms = featureSearchText(title, description).split(" ").filter(Boolean).slice(0, SEARCH_TERMS);
  if (terms.length === 0) {
    return [];
  }
  const rows = await ctx.db
    .query("featureRequests")
    .withSearchIndex("search_text", (q) => q.search("searchText", terms.join(" ")))
    .take(25);
  return rows
    .filter((row) => row.status !== "merged")
    .map((row) => ({ row, score: featureSimilarity({ title, description }, { title: row.title, description: row.description }) }))
    .sort((left, right) => right.score - left.score);
}

async function companyVote(ctx: Ctx, requestId: Id<"featureRequests">, tenantId: Id<"tenants">) {
  return await ctx.db
    .query("featureRequestVotes")
    .withIndex("by_request_and_company", (q) => q.eq("requestId", requestId).eq("tenantId", tenantId))
    .unique();
}

async function recount(ctx: MutationCtx, requestId: Id<"featureRequests">) {
  const votes = await ctx.db
    .query("featureRequestVotes")
    .withIndex("by_request", (q) => q.eq("requestId", requestId))
    .take(1000);
  return votes.length;
}

/** Adds this company's vote (once). Returns false when the company already voted. */
async function addVote(
  ctx: MutationCtx,
  request: Doc<"featureRequests">,
  actor: { tenantId: Id<"tenants">; userId: Id<"users"> },
  note: string,
) {
  const existing = await companyVote(ctx, request._id, actor.tenantId);
  const now = Date.now();
  if (existing) {
    if (note && !existing.note) {
      await ctx.db.patch(existing._id, { note });
    }
    return false;
  }
  await ctx.db.insert("featureRequestVotes", {
    requestId: request._id,
    tenantId: actor.tenantId,
    userId: actor.userId,
    ...(note ? { note } : {}),
    createdAt: now,
  });
  await ctx.db.patch(request._id, { voteCount: request.voteCount + 1, lastVotedAt: now, updatedAt: now });
  return true;
}

// --- Company admins ---

const suggestion = v.object({
  id: v.id("featureRequests"),
  title: v.string(),
  status,
  voteCount: v.number(),
  votedByUs: v.boolean(),
  /** Close enough that submitting would add a vote to this request instead. */
  willMerge: v.boolean(),
});

/** Existing requests like the one being typed, so the admin can upvote instead. */
export const findSimilar = query({
  args: { title: v.string(), description: v.optional(v.string()) },
  returns: v.array(suggestion),
  handler: async (ctx, args) => {
    const actor = await requirePermission(ctx, "admin.access");
    const title = args.title.trim().slice(0, TITLE_MAX);
    const description = (args.description ?? "").trim().slice(0, DESCRIPTION_MAX);
    if (featureTokens(title).size === 0) {
      return [];
    }
    const scored = await similarRequests(ctx, title, description);
    const firstMerge = scored.find(({ row, score }) => score >= MERGE_THRESHOLD && VOTABLE.has(row.status));
    const out = [];
    for (const { row, score } of scored.filter(({ score }) => score >= SUGGEST_THRESHOLD).slice(0, 5)) {
      out.push({
        id: row._id,
        title: row.title,
        status: row.status,
        voteCount: row.voteCount,
        votedByUs: (await companyVote(ctx, row._id, actor.company._id)) !== null,
        willMerge: firstMerge?.row._id === row._id && score >= MERGE_THRESHOLD,
      });
    }
    return out;
  },
});

/**
 * Submit a request. With `upvoteId` the admin picked an existing request.
 * Otherwise a close enough open request gets this company's vote (with this
 * wording as the company's note) and only a new idea creates a row.
 */
export const submit = mutation({
  args: { title: v.string(), description: v.optional(v.string()), upvoteId: v.optional(v.id("featureRequests")) },
  returns: v.object({
    outcome: v.union(v.literal("created"), v.literal("upvoted"), v.literal("already_voted")),
    requestId: v.id("featureRequests"),
    title: v.string(),
  }),
  handler: async (ctx, args) => {
    const actor = await requirePermission(ctx, "admin.access");
    const title = cleanTitle(args.title);
    const description = cleanText(args.description, DESCRIPTION_MAX, "Details");
    const voter = { tenantId: actor.company._id, userId: actor.user._id };
    const note = description ? `${title}\n\n${description}` : title;

    let target: Doc<"featureRequests"> | null = null;
    if (args.upvoteId) {
      target = await ctx.db.get(args.upvoteId);
      if (!target || target.status === "merged") {
        throw itamError("NOT_FOUND", "That request was not found.");
      }
    } else {
      const best = (await similarRequests(ctx, title, description)).find(
        ({ row, score }) => score >= MERGE_THRESHOLD && VOTABLE.has(row.status),
      );
      target = best?.row ?? null;
    }

    if (target) {
      const added = await addVote(ctx, target, voter, note);
      if (added) {
        await writeAudit(ctx, {
          tenantId: actor.company._id,
          actorUserId: actor.user._id,
          action: "feature_request.upvoted",
          entityTable: "featureRequests",
          entityId: target._id,
          afterJson: JSON.stringify({ title: target.title, asked: title }),
        });
      }
      return { outcome: added ? ("upvoted" as const) : ("already_voted" as const), requestId: target._id, title: target.title };
    }

    const now = Date.now();
    const recent = await ctx.db
      .query("featureRequests")
      .withIndex("by_creator_company_and_created", (q) =>
        q.eq("createdByTenantId", actor.company._id).gt("createdAt", now - 24 * 60 * 60 * 1000),
      )
      .take(DAILY_NEW_PER_COMPANY);
    if (recent.length >= DAILY_NEW_PER_COMPANY) {
      throw itamError("BAD_REQUEST", "Your company has sent a lot of requests today. Try again tomorrow, or upvote an existing one.");
    }
    const requestId = await ctx.db.insert("featureRequests", {
      title,
      description,
      searchText: featureSearchText(title, description),
      status: "open",
      voteCount: 1,
      createdByTenantId: actor.company._id,
      createdByUserId: actor.user._id,
      createdAt: now,
      updatedAt: now,
      lastVotedAt: now,
    });
    await ctx.db.insert("featureRequestVotes", {
      requestId,
      tenantId: actor.company._id,
      userId: actor.user._id,
      createdAt: now,
    });
    await writeAudit(ctx, {
      tenantId: actor.company._id,
      actorUserId: actor.user._id,
      action: "feature_request.created",
      entityTable: "featureRequests",
      entityId: requestId,
      afterJson: JSON.stringify({ title }),
    });
    return { outcome: "created" as const, requestId, title };
  },
});

export const upvote = mutation({
  args: { requestId: v.id("featureRequests") },
  returns: v.object({ added: v.boolean() }),
  handler: async (ctx, args) => {
    const actor = await requirePermission(ctx, "admin.access");
    const request = await ctx.db.get(args.requestId);
    if (!request || request.status === "merged") {
      throw itamError("NOT_FOUND", "That request was not found.");
    }
    if (!VOTABLE.has(request.status)) {
      throw itamError("BAD_REQUEST", "That request is closed.");
    }
    const added = await addVote(ctx, request, { tenantId: actor.company._id, userId: actor.user._id }, "");
    if (added) {
      await writeAudit(ctx, {
        tenantId: actor.company._id,
        actorUserId: actor.user._id,
        action: "feature_request.upvoted",
        entityTable: "featureRequests",
        entityId: request._id,
        afterJson: JSON.stringify({ title: request.title }),
      });
    }
    return { added };
  },
});

/** Withdraw this company's vote. A request nobody votes for anymore is deleted while still open. */
export const removeVote = mutation({
  args: { requestId: v.id("featureRequests") },
  returns: v.null(),
  handler: async (ctx, args) => {
    const actor = await requirePermission(ctx, "admin.access");
    const request = await ctx.db.get(args.requestId);
    const vote = request ? await companyVote(ctx, request._id, actor.company._id) : null;
    if (!request || !vote) {
      return null;
    }
    await ctx.db.delete(vote._id);
    const remaining = await recount(ctx, request._id);
    if (remaining === 0 && request.status === "open") {
      await ctx.db.delete(request._id);
    } else {
      await ctx.db.patch(request._id, { voteCount: remaining, updatedAt: Date.now() });
    }
    await writeAudit(ctx, {
      tenantId: actor.company._id,
      actorUserId: actor.user._id,
      action: "feature_request.vote_removed",
      entityTable: "featureRequests",
      entityId: request._id,
      afterJson: JSON.stringify({ title: request.title }),
    });
    return null;
  },
});

const companyRow = v.object({
  id: v.id("featureRequests"),
  title: v.string(),
  status,
  voteCount: v.number(),
  operatorNote: v.union(v.string(), v.null()),
  votedByUs: v.boolean(),
  /** This company's own wording (the original description, or the note it sent). */
  ourNote: v.union(v.string(), v.null()),
  createdByUs: v.boolean(),
  updatedAt: v.number(),
});

/** This company's requests and votes, plus the most wanted open requests to upvote. */
export const listForCompany = query({
  args: {},
  returns: v.object({ ours: v.array(companyRow), popular: v.array(companyRow) }),
  handler: async (ctx) => {
    const actor = await requirePermission(ctx, "admin.access");
    const tenantId = actor.company._id;
    const votes = await ctx.db
      .query("featureRequestVotes")
      .withIndex("by_company", (q) => q.eq("tenantId", tenantId))
      .take(200);
    const voteByRequest = new Map(votes.map((vote) => [vote.requestId, vote]));

    async function view(row: Doc<"featureRequests">) {
      const vote = voteByRequest.get(row._id) ?? null;
      const createdByUs = row.createdByTenantId === tenantId;
      return {
        id: row._id,
        title: row.title,
        status: row.status,
        voteCount: row.voteCount,
        operatorNote: row.operatorNote ?? null,
        votedByUs: vote !== null,
        ourNote: createdByUs ? row.description || null : (vote?.note ?? null),
        createdByUs,
        updatedAt: row.updatedAt,
      };
    }

    const ours = [];
    const seen = new Set<string>();
    for (const vote of votes) {
      let row = await ctx.db.get(vote.requestId);
      // A merged request points at the one that carries the votes now.
      if (row?.mergedIntoId) row = await ctx.db.get(row.mergedIntoId);
      if (!row || seen.has(row._id)) continue;
      seen.add(row._id);
      ours.push(await view(row));
    }
    ours.sort((left, right) => right.updatedAt - left.updatedAt);

    const recent = await ctx.db.query("featureRequests").withIndex("by_last_voted").order("desc").take(200);
    const popular = [];
    for (const row of recent
      .filter((candidate) => VOTABLE.has(candidate.status) && !voteByRequest.has(candidate._id))
      .sort((left, right) => right.voteCount - left.voteCount)
      .slice(0, 10)) {
      popular.push(await view(row));
    }
    return { ours, popular };
  },
});

// --- Platform operators ---

export const listForOperator = query({
  args: {},
  returns: v.array(
    v.object({
      id: v.id("featureRequests"),
      title: v.string(),
      description: v.string(),
      status,
      voteCount: v.number(),
      operatorNote: v.union(v.string(), v.null()),
      mergedIntoId: v.union(v.id("featureRequests"), v.null()),
      createdAt: v.number(),
      lastVotedAt: v.number(),
      votes: v.array(
        v.object({
          companyName: v.string(),
          companySlug: v.string(),
          voterName: v.string(),
          note: v.union(v.string(), v.null()),
          createdAt: v.number(),
          original: v.boolean(),
        }),
      ),
    }),
  ),
  handler: async (ctx) => {
    await requireReadyOperator(ctx);
    const rows = await ctx.db.query("featureRequests").withIndex("by_last_voted").order("desc").take(300);
    const out = [];
    for (const row of rows) {
      const votes = await ctx.db
        .query("featureRequestVotes")
        .withIndex("by_request", (q) => q.eq("requestId", row._id))
        .take(100);
      const voteViews = [];
      for (const vote of votes) {
        const company = await ctx.db.get(vote.tenantId);
        const user = await ctx.db.get(vote.userId);
        voteViews.push({
          companyName: company?.name ?? "Deleted company",
          companySlug: company?.slug ?? "",
          voterName: user?.displayName ?? "Unknown",
          note: vote.note ?? null,
          createdAt: vote.createdAt,
          original: vote.tenantId === row.createdByTenantId,
        });
      }
      voteViews.sort((left, right) => left.createdAt - right.createdAt);
      out.push({
        id: row._id,
        title: row.title,
        description: row.description,
        status: row.status,
        voteCount: row.voteCount,
        operatorNote: row.operatorNote ?? null,
        mergedIntoId: row.mergedIntoId ?? null,
        createdAt: row.createdAt,
        lastVotedAt: row.lastVotedAt,
        votes: voteViews,
      });
    }
    return out;
  },
});

export const setStatus = mutation({
  args: {
    requestId: v.id("featureRequests"),
    status: v.union(v.literal("open"), v.literal("planned"), v.literal("in_progress"), v.literal("shipped"), v.literal("declined")),
    /** Shown to every voting company. `null` clears it; omitted keeps it. */
    note: v.optional(v.union(v.string(), v.null())),
  },
  returns: v.null(),
  handler: async (ctx, args) => {
    const { operator } = await requireReadyOperator(ctx);
    const request = await ctx.db.get(args.requestId);
    if (!request || request.status === "merged") {
      throw itamError("NOT_FOUND", "That request was not found.");
    }
    const patch: Partial<Doc<"featureRequests">> = { status: args.status, updatedAt: Date.now() };
    if (args.note !== undefined) {
      const note = cleanText(args.note, NOTE_MAX, "Note");
      patch.operatorNote = note || undefined;
    }
    await ctx.db.patch(request._id, patch);
    await writeAudit(ctx, {
      actorOperatorId: operator._id,
      action: "feature_request.status_changed",
      entityTable: "featureRequests",
      entityId: request._id,
      beforeJson: JSON.stringify({ status: request.status }),
      afterJson: JSON.stringify({ status: args.status, note: patch.operatorNote ?? request.operatorNote ?? null }),
    });
    return null;
  },
});

/** Folds a duplicate into another request: its votes move over (one per company) and it closes as merged. */
export const merge = mutation({
  args: { sourceId: v.id("featureRequests"), targetId: v.id("featureRequests") },
  returns: v.object({ moved: v.number() }),
  handler: async (ctx, args) => {
    const { operator } = await requireReadyOperator(ctx);
    if (args.sourceId === args.targetId) {
      throw itamError("BAD_REQUEST", "Pick a different request to merge into.");
    }
    const source = await ctx.db.get(args.sourceId);
    const target = await ctx.db.get(args.targetId);
    if (!source || !target || source.status === "merged" || target.status === "merged") {
      throw itamError("NOT_FOUND", "That request was not found.");
    }
    const votes = await ctx.db
      .query("featureRequestVotes")
      .withIndex("by_request", (q) => q.eq("requestId", source._id))
      .take(1000);
    let moved = 0;
    for (const vote of votes) {
      const sourceWording = vote.note ?? (vote.tenantId === source.createdByTenantId ? `${source.title}\n\n${source.description}`.trim() : undefined);
      const existing = await companyVote(ctx, target._id, vote.tenantId);
      if (existing) {
        if (sourceWording && !existing.note) await ctx.db.patch(existing._id, { note: sourceWording });
        await ctx.db.delete(vote._id);
      } else {
        await ctx.db.patch(vote._id, { requestId: target._id, ...(sourceWording ? { note: sourceWording } : {}) });
        moved += 1;
      }
    }
    const now = Date.now();
    await ctx.db.patch(target._id, {
      voteCount: await recount(ctx, target._id),
      lastVotedAt: Math.max(target.lastVotedAt, source.lastVotedAt),
      updatedAt: now,
    });
    await ctx.db.patch(source._id, { status: "merged", mergedIntoId: target._id, voteCount: 0, updatedAt: now });
    await writeAudit(ctx, {
      actorOperatorId: operator._id,
      action: "feature_request.merged",
      entityTable: "featureRequests",
      entityId: source._id,
      afterJson: JSON.stringify({ into: target._id, title: target.title, moved }),
    });
    return { moved };
  },
});
