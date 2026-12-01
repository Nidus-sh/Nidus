import {
  FRESHDESK_FIXTURE_LINK_TAG,
  FRESHDESK_FIXTURE_REVIEW_TAG,
  FRESHDESK_FIXTURE_UNKNOWN_TAG,
  LIST_CAP,
  RELIABILITY_RECURRING_THRESHOLD,
  canonicalAssetTag,
  freshdeskNewTicketUrl,
  freshdeskTicketHref,
  freshdeskTicketUrl,
  parseFreshdeskTicketRef,
  ticketQualifies,
  type TicketClassification,
} from "@itam/shared";
import { v } from "convex/values";
import { findAssetByTag } from "./lib/assetTags";
import { internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import {
  action,
  internalAction,
  internalMutation,
  internalQuery,
  mutation,
  query,
  type MutationCtx,
  type QueryCtx,
} from "./_generated/server";
import { requirePermission } from "./lib/access";
import { assetOutOfScope, inScope, loadLocationScope, type LocationScope } from "./lib/locationScope";
import { writeAudit } from "./lib/audit";
import { companyBySlug, requireCompanyDoc } from "./lib/company";
import { assertSecretOmitted } from "./lib/discoverySettings";
import { itamError } from "./lib/errors";
import { hasEntitlement, requireEntitlement } from "./lib/billing";
import {
  checkFreshdeskConnection,
  fetchFreshdeskTicket,
  fetchFreshdeskTickets,
  type FreshdeskConnectionCheck,
  type FreshdeskLookupFailure,
} from "./lib/freshdeskFetch";
import {
  evaluateAssetReliability,
  ingestIncomingTickets,
  liveReliability,
  type TicketIngestStats,
} from "./lib/freshdeskIngest";
import {
  freshdeskFixtures,
  type IngestChannel,
  type ParsedFreshdeskTicket,
} from "./lib/freshdeskModel";
import {
  describeFreshdeskRow,
  existingFreshdeskSecrets,
  freshdeskAuditView,
  freshdeskEnvMatchesCompany,
  freshdeskRuntimeFromRow,
  normalizeFreshdeskWrite,
  parseFreshdeskSettings,
  readFreshdeskEnv,
  type FreshdeskRuntime,
} from "./lib/freshdeskSettings";
import { localDevBypassEnabled } from "./lib/localDevBypass";
import { ticketClassification } from "./validators";
import { sealSecret } from "./lib/secretBox";
import { sidebarTokenFor } from "./lib/freshdeskAuth";

type Reader = QueryCtx | MutationCtx;

const ENV_OVERLAP_MS = 2 * 60 * 60 * 1000;

const ticketValidator = v.object({
  freshdeskTicketId: v.string(),
  subject: v.string(),
  status: v.string(),
  openedAt: v.union(v.number(), v.null()),
  url: v.union(v.string(), v.null()),
  requesterEmail: v.union(v.string(), v.null()),
  description: v.union(v.string(), v.null()),
  explicitTags: v.array(v.string()),
});

const channelValidator = v.union(
  v.literal("webhook_new"),
  v.literal("sync"),
  v.literal("sample"),
  v.literal("manual"),
  v.literal("sidebar"),
);

function freshdeskDryRun(): "fixtures" | "fail" | null {
  const mode = process.env.ITAM_FRESHDESK_DRY_RUN?.trim();
  if (mode === "fail") {
    return "fail";
  }
  if (mode === "fixtures" || localDevBypassEnabled()) {
    return "fixtures";
  }
  return null;
}

function safeError(error: unknown, secrets: string[]) {
  const message = error instanceof Error ? error.message : "Freshdesk sync failed.";
  let safe = message;
  for (const secret of secrets) {
    if (secret.length >= 8) {
      safe = safe.split(secret).join("[redacted]");
    }
  }
  return safe.slice(0, 300);
}

async function providerRows(ctx: Reader, tenantId: Id<"tenants">) {
  const rows = await ctx.db
    .query("integrationConfigs")
    .withIndex("by_company_and_provider", (q) => q.eq("tenantId", tenantId).eq("provider", "freshdesk"))
    .take(5);
  rows.sort((left, right) => right.updatedAt - left.updatedAt);
  return rows;
}

async function saveFreshdesk(
  ctx: MutationCtx,
  args: {
    rows: Doc<"integrationConfigs">[];
    current: Doc<"integrationConfigs"> | null;
    tenantId: Id<"tenants">;
    enabled: boolean;
    settingsJson: string;
    secretValue?: string;
    actorUserId: Id<"users">;
    now: number;
  },
) {
  const document = {
    tenantId: args.tenantId,
    provider: "freshdesk" as const,
    enabled: args.enabled,
    settingsJson: args.settingsJson,
    secretEnvName: "FRESHDESK_API_KEY",
    ...(args.secretValue ? { secretValue: sealSecret(args.secretValue, "integration", args.tenantId) } : { secretValue: undefined }),
    updatedByUserId: args.actorUserId,
    updatedAt: args.now,
  };
  const configId = args.current ? args.current._id : await ctx.db.insert("integrationConfigs", document);
  if (args.current) {
    await ctx.db.patch(args.current._id, document);
  }
  for (const extra of args.rows.slice(1)) {
    await ctx.db.delete(extra._id);
  }
  return configId;
}

async function runtimeForCompany(ctx: Reader, company: Doc<"tenants">, now: number): Promise<FreshdeskRuntime | null> {
  // Freshdesk is an add-on (#97): without it nothing syncs and webhooks are refused; settings stay.
  if (!(await hasEntitlement(ctx, company, "freshdesk"))) {
    return null;
  }
  const rows = await providerRows(ctx, company._id);
  const row = rows[0] ?? null;
  if (row) {
    return freshdeskRuntimeFromRow(row, now);
  }
  const env = readFreshdeskEnv();
  if (!env || !freshdeskEnvMatchesCompany(company.slug)) {
    return null;
  }
  return {
    ...env,
    ingestSince: now - ENV_OVERLAP_MS,
    persistWatermark: false,
  };
}

/**
 * A ticket as `scope` (#66) may see it: links to assets outside the scope are
 * left out, and a ticket linked only to such assets is hidden (null). Unlinked
 * tickets name no location, so everyone with support.read sees them.
 */
async function presentTicket(ctx: Reader, ticket: Doc<"tickets">, scope: LocationScope) {
  const links = await ctx.db
    .query("ticketAssetLinks")
    .withIndex("by_ticket", (q) => q.eq("ticketId", ticket._id))
    .take(10);
  const presented = [];
  let hiddenLinks = 0;
  for (const link of links) {
    if (link.tenantId !== ticket.tenantId) {
      continue;
    }
    const asset = await ctx.db.get(link.assetId);
    if (!asset || asset.tenantId !== ticket.tenantId) {
      continue;
    }
    if (!inScope(scope, asset.locationId)) {
      hiddenLinks += 1;
      continue;
    }
    presented.push({
      id: link._id,
      assetId: asset._id,
      assetTag: asset.assetTag,
      assetName: asset.name,
      linkSource: link.linkSource,
      linkedAt: link.linkedAt,
      qualifying: link.qualifying,
    });
  }
  if (hiddenLinks > 0 && presented.length === 0) {
    return null;
  }
  return {
    id: ticket._id,
    external: {
      freshdeskTicketId: ticket.freshdeskTicketId,
      subject: ticket.subject,
      status: ticket.status,
      openedAt: ticket.openedAt,
      url: ticket.url ?? null,
      requesterEmail: ticket.requesterEmail ?? null,
      descriptionExcerpt: ticket.descriptionExcerpt ?? null,
    },
    itam: {
      origin: ticket.origin,
      classification: ticket.classification,
      classifiedAt: ticket.classifiedAt ?? null,
      assetTagsSeen: ticket.assetTagsSeen,
      links: presented,
    },
  };
}

/** A reliability review, or null when its asset is gone or outside `scope` (#66). */
type LiveOf = (assetId: Id<"assets">) => Promise<Awaited<ReturnType<typeof liveReliability>>>;

/** One live reliability lookup per asset for the length of a query (#172). */
function memoLive(ctx: Reader, tenantId: Id<"tenants">, now: number): LiveOf {
  const cache = new Map<Id<"assets">, ReturnType<typeof liveReliability>>();
  return (assetId) => {
    let found = cache.get(assetId);
    if (!found) {
      found = liveReliability(ctx, tenantId, assetId, now);
      cache.set(assetId, found);
    }
    return found;
  };
}

async function presentReview(
  ctx: Reader,
  review: Doc<"reliabilityReviews">,
  now: number,
  scope: LocationScope,
  liveOf: LiveOf = memoLive(ctx, review.tenantId, now),
) {
  const asset = await ctx.db.get(review.assetId);
  if (!asset || asset.tenantId !== review.tenantId || !inScope(scope, asset.locationId)) {
    return null;
  }
  // A decided review shows its recorded counts, so only open ones need the live window.
  const live =
    review.status === "open"
      ? (await liveOf(asset._id)).snapshot
      : { qualifyingTicketCount: review.qualifyingTicketCount, recurringIncidentCount: review.recurringIncidentCount ?? 0 };
  return {
    id: review._id,
    assetId: asset._id,
    assetTag: asset.assetTag,
    assetName: asset.name,
    assetStatus: asset.status,
    assetArchived: asset.isArchived,
    status: review.status,
    qualifyingTicketCount: review.qualifyingTicketCount,
    recurringIncidentCount: review.recurringIncidentCount ?? 0,
    windowStart: review.windowStart,
    windowEnd: review.windowEnd,
    openedAt: review.openedAt,
    resolvedAt: review.resolvedAt ?? null,
    liveQualifyingTicketCount: live.qualifyingTicketCount,
    liveRecurringIncidentCount: live.recurringIncidentCount,
    recordKind: "itam" as const,
  };
}

export const getSettings = query({
  args: {},
  handler: async (ctx) => {
    const access = await requirePermission(ctx, "admin.access");
    const rows = await providerRows(ctx, access.company._id);
    const settings = describeFreshdeskRow(rows[0] ?? null, access.company.slug);
    const recent = await ctx.db
      .query("integrationSyncRuns")
      .withIndex("by_company_provider_started", (q) =>
        q.eq("tenantId", access.company._id).eq("provider", "freshdesk"),
      )
      .order("desc")
      .take(1);
    const run = recent[0] ?? null;
    const secrets = existingFreshdeskSecrets(rows[0] ?? null);
    const envSecrets = !rows[0] && freshdeskEnvMatchesCompany(access.company.slug) ? readFreshdeskEnv() : null;
    const webhookSecret = secrets.webhookSecret ?? envSecrets?.webhookSecret ?? null;
    const payload = {
      ...settings,
      /** Paste into the Freshdesk sidebar app. Not the webhook secret, and it cannot create tickets. */
      sidebarToken: webhookSecret ? await sidebarTokenFor(webhookSecret) : null,
      sampleAllowed: freshdeskDryRun() === "fixtures",
      fixtureTags: {
        link: FRESHDESK_FIXTURE_LINK_TAG,
        review: FRESHDESK_FIXTURE_REVIEW_TAG,
        unknown: FRESHDESK_FIXTURE_UNKNOWN_TAG,
      },
      lastSync: run
        ? {
            status: run.status,
            startedAt: run.startedAt,
            finishedAt: run.finishedAt ?? null,
            error: run.error ?? null,
          }
        : null,
    };
    assertSecretOmitted(payload, [secrets.apiKey, secrets.webhookSecret, envSecrets?.apiKey, envSecrets?.webhookSecret]);
    return payload;
  },
});

export const updateSettings = mutation({
  args: {
    enabled: v.boolean(),
    domain: v.string(),
    assetTagField: v.optional(v.string()),
    apiKey: v.optional(v.string()),
    webhookSecret: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const access = await requirePermission(ctx, "admin.access");
    if (args.enabled) {
      await requireEntitlement(ctx, access.company, "freshdesk");
    }
    const rows = await providerRows(ctx, access.company._id);
    const current = rows[0] ?? null;
    const now = Date.now();
    const existing = existingFreshdeskSecrets(current);
    const stored = parseFreshdeskSettings(current?.settingsJson);
    const next = normalizeFreshdeskWrite(args, existing, stored.ingestSince, now);
    const after = freshdeskAuditView({
      enabled: next.enabled,
      domain: next.domain,
      assetTagField: next.assetTagField,
      ingestSince: next.ingestSince,
      apiKey: next.apiKey,
      webhookSecret: next.webhookSecret,
    });
    assertSecretOmitted(after, [args.apiKey, args.webhookSecret, next.apiKey, next.webhookSecret]);
    const configId = await saveFreshdesk(ctx, {
      rows,
      current,
      tenantId: access.company._id,
      enabled: next.enabled,
      settingsJson: next.settingsJson,
      secretValue: next.secretValue,
      actorUserId: access.user._id,
      now,
    });
    await writeAudit(ctx, {
      tenantId: access.company._id,
      actorUserId: access.user._id,
      action: "admin.freshdesk_settings_updated",
      entityTable: "integrationConfigs",
      entityId: configId,
      afterJson: JSON.stringify(after),
    });
    return {
      updatedAt: now,
      apiKeyLast4: after.apiKey.last4,
      webhookSecretLast4: after.webhookSecret.last4,
      ingestSince: next.ingestSince,
    };
  },
});

export const overview = query({
  args: {},
  handler: async (ctx) => {
    const access = await requirePermission(ctx, "support.read");
    const scope = await loadLocationScope(ctx, access);
    const now = Date.now();
    const liveOf = memoLive(ctx, access.company._id, now);
    const rows = await ctx.db
      .query("tickets")
      .withIndex("by_company_and_opened", (q) => q.eq("tenantId", access.company._id))
      .order("desc")
      .take(LIST_CAP + 1);
    const tickets = [];
    for (const row of rows.slice(0, LIST_CAP)) {
      const presented = await presentTicket(ctx, row, scope);
      if (presented) tickets.push(presented);
    }
    const reviews = [];
    for (const status of ["open", "replacement_recommended", "dismissed"] as const) {
      const found = await ctx.db
        .query("reliabilityReviews")
        .withIndex("by_company_and_status", (q) => q.eq("tenantId", access.company._id).eq("status", status))
        .take(LIST_CAP);
      for (const review of found) {
        const presented = await presentReview(ctx, review, now, scope, liveOf);
        if (presented) {
          reviews.push(presented);
        }
      }
    }
    const seenAssets = new Set<string>();
    const recurringSignals = [];
    for (const ticket of tickets) {
      for (const link of ticket.itam.links) {
        if (seenAssets.has(link.assetId) || seenAssets.size >= 40) {
          continue;
        }
        seenAssets.add(link.assetId);
        const live = await liveOf(link.assetId);
        if (
          live.snapshot.recurringIncidentCount >= RELIABILITY_RECURRING_THRESHOLD &&
          !live.snapshot.reviewRequired
        ) {
          recurringSignals.push({
            assetId: link.assetId,
            assetTag: link.assetTag,
            assetName: link.assetName,
            recurringClassification: live.snapshot.recurringClassification,
            recurringIncidentCount: live.snapshot.recurringIncidentCount,
            qualifyingTicketCount: live.snapshot.qualifyingTicketCount,
            provisional: true as const,
          });
        }
      }
    }
    const settings = describeFreshdeskRow((await providerRows(ctx, access.company._id))[0] ?? null, access.company.slug);
    return {
      tickets,
      capped: rows.length > LIST_CAP,
      reviews,
      recurringSignals,
      sampleAllowed: freshdeskDryRun() === "fixtures",
      fixtureTags: {
        link: FRESHDESK_FIXTURE_LINK_TAG,
        review: FRESHDESK_FIXTURE_REVIEW_TAG,
        unknown: FRESHDESK_FIXTURE_UNKNOWN_TAG,
      },
      connector: {
        enabled: settings.enabled && !settings.problem,
        ingestSince: settings.ingestSince,
      },
    };
  },
});

export const getTicket = query({
  args: { ticketId: v.id("tickets") },
  handler: async (ctx, args) => {
    const access = await requirePermission(ctx, "support.read");
    const ticket = await requireCompanyDoc(
      await ctx.db.get(args.ticketId),
      access.company._id,
      "Ticket was not found.",
    );
    const presented = await presentTicket(ctx, ticket, await loadLocationScope(ctx, access));
    if (!presented) {
      throw itamError("NOT_FOUND", "Ticket was not found.");
    }
    return presented;
  },
});

export const getReview = query({
  args: { reviewId: v.id("reliabilityReviews") },
  handler: async (ctx, args) => {
    const access = await requirePermission(ctx, "support.read");
    const review = await requireCompanyDoc(
      await ctx.db.get(args.reviewId),
      access.company._id,
      "Review was not found.",
    );
    const presented = await presentReview(ctx, review, Date.now(), await loadLocationScope(ctx, access));
    if (!presented) {
      throw itamError("NOT_FOUND", "Review was not found.");
    }
    return presented;
  },
});

export const forAsset = query({
  args: { assetId: v.id("assets") },
  handler: async (ctx, args) => {
    const access = await requirePermission(ctx, "support.read");
    const asset = await requireCompanyDoc(
      await ctx.db.get(args.assetId),
      access.company._id,
      "Asset was not found.",
    );
    const scope = await loadLocationScope(ctx, access);
    if (!inScope(scope, asset.locationId)) {
      throw itamError("NOT_FOUND", "Asset was not found.");
    }
    const now = Date.now();
    // Only the public domain leaves the server: never the API key or webhook secret.
    const settings = describeFreshdeskRow(
      (await providerRows(ctx, access.company._id))[0] ?? null,
      access.company.slug,
    );
    const connected = settings.enabled && !settings.problem && settings.domain !== null;
    const domain = connected ? settings.domain : null;
    const links = await ctx.db
      .query("ticketAssetLinks")
      .withIndex("by_asset", (q) => q.eq("assetId", asset._id))
      .take(LIST_CAP + 1);
    const tickets = [];
    for (const link of links.slice(0, LIST_CAP)) {
      if (link.tenantId !== access.company._id) {
        continue;
      }
      const ticket = await ctx.db.get(link.ticketId);
      if (!ticket || ticket.tenantId !== access.company._id) {
        continue;
      }
      const presented = await presentTicket(ctx, ticket, scope);
      if (!presented) continue;
      tickets.push({
        ...presented,
        linkSource: link.linkSource,
        href: domain ? freshdeskTicketHref(ticket.url, domain, ticket.freshdeskTicketId) : null,
      });
    }
    const live = await liveReliability(ctx, access.company._id, asset._id, now);
    const reviews = [];
    for (const review of live.reviews) {
      const presented = await presentReview(ctx, review, now, scope, async () => live);
      if (presented) {
        reviews.push(presented);
      }
    }
    return {
      assetId: asset._id,
      assetTag: asset.assetTag,
      assetStatus: asset.status,
      assetArchived: asset.isArchived,
      tickets,
      capped: links.length > LIST_CAP,
      reviews,
      live: live.snapshot,
      connector: {
        connected,
        domain,
        newTicketUrl: freshdeskNewTicketUrl(domain),
      },
    };
  },
});

export const classify = mutation({
  args: {
    ticketId: v.id("tickets"),
    classification: ticketClassification,
  },
  handler: async (ctx, args) => {
    const access = await requirePermission(ctx, "support.write");
    const ticket = await requireCompanyDoc(
      await ctx.db.get(args.ticketId),
      access.company._id,
      "Ticket was not found.",
    );
    const now = Date.now();
    await ctx.db.patch(ticket._id, {
      classification: args.classification,
      classifiedAt: now,
      classifiedByUserId: access.user._id,
    });
    const qualifying = ticketQualifies(args.classification);
    const links = await ctx.db
      .query("ticketAssetLinks")
      .withIndex("by_ticket", (q) => q.eq("ticketId", ticket._id))
      .take(20);
    const assets = new Set<Id<"assets">>();
    for (const link of links) {
      if (link.tenantId !== access.company._id) {
        continue;
      }
      await ctx.db.patch(link._id, { qualifying });
      assets.add(link.assetId);
    }
    for (const assetId of assets) {
      await evaluateAssetReliability(ctx, {
        tenantId: access.company._id,
        assetId,
        now,
        actorUserId: access.user._id,
      });
    }
    await writeAudit(ctx, {
      tenantId: access.company._id,
      actorUserId: access.user._id,
      action: "support.ticket_classified",
      entityTable: "tickets",
      entityId: ticket._id,
      beforeJson: JSON.stringify({ classification: ticket.classification }),
      afterJson: JSON.stringify({ classification: args.classification }),
    });
    return { ticketId: ticket._id, classification: args.classification as TicketClassification };
  },
});

type ManualLinkResult = {
  ticketId: Id<"tickets"> | null;
  freshdeskTicketId: string;
  linked: boolean;
  reviewsOpened: number;
  assetsCreated: 0;
  /** True when subject and status came from the Freshdesk API, not what was typed. */
  verified: boolean;
  subject: string;
  status: string;
};

function lookupError(
  failure: FreshdeskLookupFailure,
  freshdeskTicketId: string,
  domain: string,
) {
  switch (failure.kind) {
    case "not_found":
      return itamError(
        "NOT_FOUND",
        `Ticket ${freshdeskTicketId} was not found in ${domain}. Check the number, or whether the ticket was deleted.`,
      );
    case "auth":
      return itamError(
        "MISCONFIGURED",
        `Freshdesk rejected the saved API key (${failure.status}). Nothing was linked. An admin can update the key under Admin → Integrations.`,
      );
    case "rate_limited":
      return itamError(
        "BAD_REQUEST",
        `Freshdesk is rate limiting requests. Nothing was linked. Try again in ${failure.retryAfterSeconds ?? 60} seconds.`,
      );
    default:
      return itamError(
        "BAD_REQUEST",
        `Freshdesk could not be reached${failure.status ? ` (${failure.status})` : ""}. Nothing was linked. Try again shortly.`,
      );
  }
}

/**
 * Manual link from the Support page and the asset Support tab. Accepts a ticket
 * number or a pasted ticket link. With working credentials the ticket is read
 * from Freshdesk first, so a dead or foreign link is refused and the stored
 * subject and status are Freshdesk's. A lookup failure writes nothing.
 */
export const linkManual = action({
  args: {
    freshdeskTicketId: v.string(),
    subject: v.optional(v.string()),
    assetTag: v.string(),
    openedAt: v.optional(v.number()),
  },
  handler: async (ctx, args): Promise<ManualLinkResult> => {
    const plan = await ctx.runQuery(internal.support.manualLinkPlan, { assetTag: args.assetTag });
    const ref = parseFreshdeskTicketRef(args.freshdeskTicketId, plan.domain);
    if (!ref.ok) {
      throw itamError("BAD_REQUEST", ref.error);
    }
    const freshdeskTicketId = ref.freshdeskTicketId;
    let incoming: ParsedFreshdeskTicket;
    let verified = false;
    if (plan.lookup) {
      const found = await fetchFreshdeskTicket(plan.lookup, freshdeskTicketId);
      if (!found.ok) {
        throw lookupError(found, freshdeskTicketId, plan.lookup.domain);
      }
      incoming = found.ticket;
      verified = true;
    } else {
      const subject = args.subject?.trim() ?? "";
      if (subject.length < 1 || subject.length > 240) {
        throw itamError(
          "BAD_REQUEST",
          "Enter the ticket subject (1–240 characters). Freshdesk is not connected, so Nidus cannot read it.",
        );
      }
      incoming = {
        freshdeskTicketId,
        subject,
        status: "Open",
        openedAt: args.openedAt ?? null,
        url: null,
        requesterEmail: null,
        description: null,
        explicitTags: [],
      };
    }
    return await ctx.runMutation(internal.support.applyManualLink, {
      assetId: plan.assetId,
      ticket: incoming,
      verified,
      domain: plan.domain,
    });
  },
});

export const manualLinkPlan = internalQuery({
  args: { assetTag: v.string() },
  handler: async (ctx, args) => {
    const access = await requirePermission(ctx, "support.write");
    const assetTag = canonicalAssetTag(args.assetTag);
    if (!assetTag) {
      throw itamError("BAD_REQUEST", "Enter a valid asset tag.");
    }
    const asset = (await findAssetByTag(ctx, access.company._id, assetTag))?.asset;
    if (!asset) {
      throw itamError("NOT_FOUND", "No asset uses that tag in this company.");
    }
    const runtime = freshdeskDryRun() ? null : await runtimeForCompany(ctx, access.company, Date.now());
    const settings = describeFreshdeskRow(
      (await providerRows(ctx, access.company._id))[0] ?? null,
      access.company.slug,
    );
    return {
      assetId: asset._id,
      domain: runtime?.domain ?? settings.domain,
      lookup: runtime
        ? { domain: runtime.domain, apiKey: runtime.apiKey, assetTagField: runtime.assetTagField }
        : null,
    };
  },
});

export const applyManualLink = internalMutation({
  args: {
    assetId: v.id("assets"),
    ticket: ticketValidator,
    verified: v.boolean(),
    domain: v.union(v.string(), v.null()),
  },
  handler: async (ctx, args): Promise<ManualLinkResult> => {
    // Checked again here: the action's read and this write are separate transactions.
    const access = await requirePermission(ctx, "support.write");
    const asset = await requireCompanyDoc(await ctx.db.get(args.assetId), access.company._id, "Asset was not found.");
    const now = Date.now();
    const incoming = args.ticket as ParsedFreshdeskTicket;
    const freshdeskTicketId = incoming.freshdeskTicketId;
    const existing = await ctx.db
      .query("tickets")
      .withIndex("by_company_and_freshdesk", (q) =>
        q.eq("tenantId", access.company._id).eq("freshdeskTicketId", freshdeskTicketId),
      )
      .unique();
    if (existing && args.verified) {
      // A live read is Freshdesk's current record: refresh the display fields
      // only. Classification, links, and openedAt stay as Nidus recorded them.
      const url = freshdeskTicketUrl(incoming.url, args.domain);
      const excerpt = incoming.description?.trim().slice(0, 400);
      await ctx.db.patch(existing._id, {
        subject: incoming.subject.trim().slice(0, 240) || existing.subject,
        status: incoming.status.trim().slice(0, 40) || existing.status,
        ...(url ? { url } : {}),
        ...(excerpt ? { descriptionExcerpt: excerpt } : {}),
      });
    }
    const stats = await ingestIncomingTickets(ctx, {
      tenantId: access.company._id,
      channel: "manual",
      tickets: [incoming],
      now,
      ingestSince: null,
      actorUserId: access.user._id,
      assetId: asset._id,
      domain: args.domain,
    });
    const ticket = await ctx.db
      .query("tickets")
      .withIndex("by_company_and_freshdesk", (q) =>
        q.eq("tenantId", access.company._id).eq("freshdeskTicketId", freshdeskTicketId),
      )
      .unique();
    return {
      ticketId: ticket?._id ?? null,
      freshdeskTicketId,
      linked: stats.linked > 0,
      reviewsOpened: stats.reviewsOpened,
      assetsCreated: stats.assetsCreated,
      verified: args.verified,
      subject: ticket?.subject ?? incoming.subject,
      status: ticket?.status ?? incoming.status,
    };
  },
});

export const connectionPlan = internalQuery({
  args: {},
  handler: async (ctx) => {
    const access = await requirePermission(ctx, "admin.access");
    const runtime = await runtimeForCompany(ctx, access.company, Date.now());
    return runtime ? { domain: runtime.domain, apiKey: runtime.apiKey } : null;
  },
});

/** Admin check that the saved domain and API key work. Reads one record; writes nothing. */
export const testConnection = action({
  args: {},
  handler: async (ctx): Promise<FreshdeskConnectionCheck> => {
    const plan = await ctx.runQuery(internal.support.connectionPlan, {});
    if (!plan) {
      return { ok: false, message: "Save an enabled Freshdesk domain, API key, and webhook secret first." };
    }
    if (freshdeskDryRun() === "fixtures") {
      return { ok: true, agentName: "Local preview (Freshdesk not called)" };
    }
    const result = await checkFreshdeskConnection(plan);
    return result.ok ? result : { ok: false, message: safeError(new Error(result.message), [plan.apiKey]) };
  },
});

async function decideReview(
  ctx: MutationCtx,
  reviewId: Id<"reliabilityReviews">,
  status: "dismissed" | "replacement_recommended",
  action: string,
) {
  const access = await requirePermission(ctx, "support.write");
  const review = await requireCompanyDoc(
    await ctx.db.get(reviewId),
    access.company._id,
    "Review was not found.",
  );
  if (await assetOutOfScope(ctx, access, review.assetId)) {
    throw itamError("NOT_FOUND", "Review was not found.");
  }
  if (review.status !== "open") {
    throw itamError("BAD_REQUEST", "This review already has a decision.");
  }
  const now = Date.now();
  await ctx.db.patch(review._id, { status, resolvedAt: now });
  await writeAudit(ctx, {
    tenantId: access.company._id,
    actorUserId: access.user._id,
    action,
    entityTable: "reliabilityReviews",
    entityId: review._id,
    beforeJson: JSON.stringify({ status: "open" }),
    afterJson: JSON.stringify({ status, assetId: review.assetId }),
  });
  return { reviewId: review._id, status };
}

export const dismissReview = mutation({
  args: { reviewId: v.id("reliabilityReviews") },
  handler: async (ctx, args) => {
    return await decideReview(ctx, args.reviewId, "dismissed", "support.review_dismissed");
  },
});

export const recommendReplacement = mutation({
  args: { reviewId: v.id("reliabilityReviews") },
  handler: async (ctx, args) => {
    return await decideReview(
      ctx,
      args.reviewId,
      "replacement_recommended",
      "support.review_replacement_recommended",
    );
  },
});

export const loadSample = mutation({
  args: {},
  handler: async (ctx) => {
    const access = await requirePermission(ctx, "support.write");
    if (freshdeskDryRun() !== "fixtures") {
      throw itamError(
        "FORBIDDEN",
        "Sample Freshdesk tickets load only for the localhost preview or the fixtures dry run.",
      );
    }
    const now = Date.now();
    const stats = await ingestIncomingTickets(ctx, {
      tenantId: access.company._id,
      channel: "sample",
      tickets: freshdeskFixtures(now),
      now,
      ingestSince: null,
      actorUserId: access.user._id,
      domain: null,
    });
    return stats;
  },
});

export const syncNow = mutation({
  args: {},
  handler: async (ctx) => {
    const access = await requirePermission(ctx, "admin.access");
    const settings = describeFreshdeskRow(
      (await providerRows(ctx, access.company._id))[0] ?? null,
      access.company.slug,
    );
    if (!settings.enabled || settings.problem) {
      throw itamError("BAD_REQUEST", "Freshdesk is not enabled for this company.");
    }
    await ctx.scheduler.runAfter(0, internal.support.syncCompany, { tenantId: access.company._id });
    return { scheduled: true as const };
  },
});

export const applyIncoming = internalMutation({
  args: {
    tenantId: v.id("tenants"),
    channel: channelValidator,
    tickets: v.array(ticketValidator),
    now: v.number(),
    ingestSince: v.union(v.number(), v.null()),
    domain: v.union(v.string(), v.null()),
    actorUserId: v.optional(v.id("users")),
    assetId: v.optional(v.id("assets")),
    runId: v.optional(v.id("integrationSyncRuns")),
  },
  handler: async (ctx, args): Promise<TicketIngestStats> => {
    const stats = await ingestIncomingTickets(ctx, {
      tenantId: args.tenantId,
      channel: args.channel as IngestChannel,
      tickets: args.tickets as ParsedFreshdeskTicket[],
      now: args.now,
      ingestSince: args.ingestSince,
      ...(args.actorUserId ? { actorUserId: args.actorUserId } : {}),
      ...(args.assetId ? { assetId: args.assetId } : {}),
      domain: args.domain,
    });
    if (args.runId) {
      const run = await ctx.db.get(args.runId);
      if (run && run.tenantId === args.tenantId) {
        await ctx.db.patch(run._id, {
          status: "succeeded",
          finishedAt: Date.now(),
          statsJson: JSON.stringify(stats),
          error: undefined,
        });
      }
    }
    return stats;
  },
});

export const webhookContext = internalQuery({
  args: { slug: v.string() },
  handler: async (ctx, args) => {
    const company = await companyBySlug(ctx, args.slug);
    if (!company || company.status !== "active") {
      return { ok: false as const, reason: "missing" as const };
    }
    const runtime = await runtimeForCompany(ctx, company, Date.now());
    if (!runtime) {
      return { ok: false as const, reason: "disabled" as const };
    }
    return {
      ok: true as const,
      tenantId: company._id,
      domain: runtime.domain,
      assetTagField: runtime.assetTagField,
      ingestSince: runtime.ingestSince,
      webhookSecret: runtime.webhookSecret,
    };
  },
});

export const sidebarRead = internalQuery({
  args: { tenantId: v.id("tenants"), assetTag: v.string() },
  handler: async (ctx, args) => {
    const company = await ctx.db.get(args.tenantId);
    if (!company || company.status !== "active") {
      return { found: false as const };
    }
    const assetTag = canonicalAssetTag(args.assetTag);
    if (!assetTag) {
      return { found: false as const };
    }
    const asset = (await findAssetByTag(ctx, args.tenantId, assetTag))?.asset;
    if (!asset) {
      return { found: false as const };
    }
    const now = Date.now();
    const links = await ctx.db
      .query("ticketAssetLinks")
      .withIndex("by_company_asset_opened", (q) =>
        q.eq("tenantId", args.tenantId).eq("assetId", asset._id).gte("openedAt", now - 1000 * 60 * 60 * 24 * 365),
      )
      .order("desc")
      .take(10);
    const history = [];
    for (const link of links) {
      const ticket = await ctx.db.get(link.ticketId);
      if (!ticket || ticket.tenantId !== args.tenantId) {
        continue;
      }
      history.push({
        freshdeskTicketId: ticket.freshdeskTicketId,
        subject: ticket.subject,
        status: ticket.status,
        openedAt: ticket.openedAt,
        classification: ticket.classification,
      });
    }
    const live = await liveReliability(ctx, args.tenantId, asset._id, now);
    return {
      found: true as const,
      assetId: asset._id,
      asset: {
        assetTag: asset.assetTag,
        name: asset.name,
        status: asset.status,
        archived: asset.isArchived,
        qualifyingTicketCount: live.snapshot.qualifyingTicketCount,
        openReview: live.reviews.some((review) => review.status === "open"),
      },
      supportHistory: history,
    };
  },
});

export const beginSyncRun = internalMutation({
  args: { tenantId: v.id("tenants") },
  handler: async (ctx, args) => {
    const company = await ctx.db.get(args.tenantId);
    if (!company || company.status !== "active") {
      return { started: false as const, runId: null };
    }
    const settings = describeFreshdeskRow((await providerRows(ctx, company._id))[0] ?? null, company.slug);
    if (!settings.enabled || settings.problem) {
      return { started: false as const, runId: null };
    }
    const recent = await ctx.db
      .query("integrationSyncRuns")
      .withIndex("by_company_provider_started", (q) =>
        q.eq("tenantId", args.tenantId).eq("provider", "freshdesk"),
      )
      .order("desc")
      .take(1);
    const current = recent[0];
    if (current?.status === "running" && Date.now() - current.startedAt < 10 * 60 * 1000) {
      return { started: false as const, runId: null };
    }
    const runId = await ctx.db.insert("integrationSyncRuns", {
      tenantId: args.tenantId,
      provider: "freshdesk",
      startedAt: Date.now(),
      status: "running",
    });
    return { started: true as const, runId };
  },
});

export const finishSyncRun = internalMutation({
  args: {
    runId: v.id("integrationSyncRuns"),
    status: v.union(v.literal("succeeded"), v.literal("failed")),
    error: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const run = await ctx.db.get(args.runId);
    if (!run) {
      return { updated: false as const };
    }
    await ctx.db.patch(run._id, {
      status: args.status,
      finishedAt: Date.now(),
      ...(args.error ? { error: args.error.slice(0, 300) } : { error: undefined }),
    });
    return { updated: true as const };
  },
});

export const persistWatermark = internalMutation({
  args: { tenantId: v.id("tenants"), ingestSince: v.number() },
  handler: async (ctx, args) => {
    const row = (await providerRows(ctx, args.tenantId))[0];
    if (!row) {
      return { updated: false as const };
    }
    const stored = parseFreshdeskSettings(row.settingsJson);
    if (stored.ingestSince !== null) {
      return { updated: false as const };
    }
    await ctx.db.patch(row._id, {
      settingsJson: JSON.stringify({
        domain: stored.domain,
        assetTagField: stored.assetTagField,
        ingestSince: args.ingestSince,
      }),
    });
    return { updated: true as const };
  },
});

export const loadRuntime = internalQuery({
  args: { tenantId: v.id("tenants") },
  handler: async (ctx, args) => {
    const company = await ctx.db.get(args.tenantId);
    if (!company || company.status !== "active") {
      return { ok: false as const, error: "Company was not found." };
    }
    const runtime = await runtimeForCompany(ctx, company, Date.now());
    if (!runtime) {
      return { ok: false as const, error: "Freshdesk is not enabled for this company." };
    }
    return { ok: true as const, ...runtime };
  },
});

export const syncCompany = internalAction({
  args: { tenantId: v.id("tenants") },
  handler: async (ctx, args): Promise<{ ok: true; stats: TicketIngestStats } | { ok: false; skipped: boolean }> => {
    const started = await ctx.runMutation(internal.support.beginSyncRun, args);
    if (!started.started || !started.runId) {
      return { ok: false as const, skipped: true as const };
    }
    const secrets: string[] = [];
    try {
      const mode = freshdeskDryRun();
      if (mode === "fail") {
        throw new Error("Freshdesk ticket list failed (401).");
      }
      const now = Date.now();
      let tickets: ParsedFreshdeskTicket[];
      let ingestSince: number | null;
      let domain: string | null;
      let channel: IngestChannel;
      if (mode === "fixtures") {
        tickets = freshdeskFixtures(now);
        ingestSince = null;
        domain = null;
        channel = "sample";
      } else {
        const runtime = await ctx.runQuery(internal.support.loadRuntime, args);
        if (!runtime.ok) {
          throw new Error(runtime.error);
        }
        secrets.push(runtime.apiKey, runtime.webhookSecret);
        if (runtime.persistWatermark) {
          await ctx.runMutation(internal.support.persistWatermark, {
            tenantId: args.tenantId,
            ingestSince: runtime.ingestSince,
          });
        }
        tickets = await fetchFreshdeskTickets(runtime);
        ingestSince = runtime.ingestSince;
        domain = runtime.domain;
        channel = "sync";
      }
      const stats = await ctx.runMutation(internal.support.applyIncoming, {
        tenantId: args.tenantId,
        channel,
        tickets,
        now,
        ingestSince,
        domain,
        runId: started.runId,
      });
      return { ok: true as const, stats };
    } catch (error) {
      await ctx.runMutation(internal.support.finishSyncRun, {
        runId: started.runId,
        status: "failed",
        error: safeError(error, secrets),
      });
      return { ok: false as const, skipped: false as const };
    }
  },
});

/** Freshdesk config rows read per cron step. Each company syncs in its own action. */
const SYNC_BATCH = 50;

/** Hourly: schedules one Freshdesk sync per enabled, active, entitled company, a page at a time. */
export const syncAll = internalMutation({
  args: { cursor: v.optional(v.union(v.string(), v.null())) },
  handler: async (ctx, args): Promise<{ scheduled: number }> => {
    const page = await ctx.db
      .query("integrationConfigs")
      .withIndex("by_provider", (q) => q.eq("provider", "freshdesk"))
      .paginate({ numItems: SYNC_BATCH, cursor: args.cursor ?? null });
    let scheduled = 0;
    for (const row of page.page) {
      if (!row.enabled) continue;
      const company = await ctx.db.get(row.tenantId);
      if (company?.status !== "active" || !(await hasEntitlement(ctx, company, "freshdesk"))) continue;
      await ctx.scheduler.runAfter(0, internal.support.syncCompany, { tenantId: row.tenantId });
      scheduled += 1;
    }
    if (!page.isDone) {
      await ctx.scheduler.runAfter(0, internal.support.syncAll, { cursor: page.continueCursor });
    }
    return { scheduled };
  },
});
