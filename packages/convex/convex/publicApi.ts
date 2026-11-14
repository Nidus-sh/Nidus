/**
 * Public API and outbound webhooks (module `api`).
 *
 * - Admins create API keys (shown once; only a SHA-256 hash is stored) with
 *   read scopes. `GET https://<site>/api/v1/...` is proxied by the web Worker
 *   to the Convex HTTP route in http.ts, which calls `authorize` (key, module
 *   and rate limit) and then `read`.
 * - Webhook endpoints get a signed POST for each subscribed event. Events come
 *   from the audit log (lib/webhooks.ts). Signature header:
 *   `Nidus-Signature: t=<unix seconds>,v1=<hex HMAC-SHA256(secret, "<t>.<body>")>`.
 *   Failed deliveries retry with backoff; 50 failures in a row turn the
 *   endpoint off.
 */
import {
  API_KEYS_MAX,
  API_KEY_PREFIX,
  API_PAGE_MAX,
  API_RATE_PER_MINUTE,
  API_SCOPES,
  WEBHOOKS_MAX,
  WEBHOOK_EVENTS,
  bytesToBase64Url,
  sha256Hex,
  webhookRetryDelay,
  type ApiScope,
} from "@itam/shared";
import { v } from "convex/values";
import { internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import { internalAction, internalMutation, internalQuery, mutation, query, type QueryCtx } from "./_generated/server";
import { requirePermission } from "./lib/access";
import { writeAudit } from "./lib/audit";
import { itamError } from "./lib/errors";
import { assertFeature, hasFeature, loadModules } from "./lib/features";
import { publicHttpsOrigin } from "./lib/mdmSources";
import { queueDeliveries } from "./lib/webhooks";

const DISABLE_AFTER_FAILURES = 50;
const DELIVERY_TIMEOUT_MS = 10_000;

function randomToken(bytes: number) {
  const buffer = new Uint8Array(bytes);
  crypto.getRandomValues(buffer);
  return bytesToBase64Url(buffer);
}

async function requireApiAdmin(ctx: Parameters<typeof requirePermission>[0]) {
  const access = await requirePermission(ctx, "admin.access");
  assertFeature(await loadModules(ctx, access.company._id), "api");
  return access;
}

/** https on a public name; the path may be anything. */
function cleanWebhookUrl(value: string) {
  let url: URL;
  try {
    url = new URL(value.trim());
  } catch {
    return null;
  }
  if (!publicHttpsOrigin(url.origin) || url.toString().length > 500) return null;
  url.hash = "";
  return url.toString();
}

/* ---------------------------------- API keys --------------------------------- */

export const listKeys = query({
  args: {},
  handler: async (ctx) => {
    const access = await requireApiAdmin(ctx);
    const rows = await ctx.db
      .query("apiKeys")
      .withIndex("by_company", (q) => q.eq("tenantId", access.company._id))
      .take(100);
    return {
      keys: rows
        .filter((row) => !row.revokedAt)
        .map((row) => ({ id: row._id, name: row.name, prefix: row.prefix, scopes: row.scopes, createdAt: row.createdAt, lastUsedAt: row.lastUsedAt ?? null })),
    };
  },
});

export const createKey = mutation({
  args: { name: v.string(), scopes: v.array(v.string()) },
  handler: async (ctx, args) => {
    const access = await requireApiAdmin(ctx);
    const tenantId = access.company._id;
    const name = args.name.trim().slice(0, 80);
    if (!name) throw itamError("BAD_REQUEST", "Name the key after what uses it.");
    const scopes = [...new Set(args.scopes)];
    if (scopes.length === 0 || !scopes.every((scope) => (API_SCOPES as readonly string[]).includes(scope))) {
      throw itamError("BAD_REQUEST", "Choose what the key can read.");
    }
    const active = (await ctx.db.query("apiKeys").withIndex("by_company", (q) => q.eq("tenantId", tenantId)).take(100)).filter((row) => !row.revokedAt);
    if (active.length >= API_KEYS_MAX) throw itamError("BAD_REQUEST", `A company can have at most ${API_KEYS_MAX} keys. Revoke one first.`);
    const key = `${API_KEY_PREFIX}${randomToken(32)}`;
    const keyId = await ctx.db.insert("apiKeys", {
      tenantId,
      name,
      prefix: key.slice(0, API_KEY_PREFIX.length + 6),
      keyHash: await sha256Hex(new TextEncoder().encode(key)),
      scopes,
      createdByUserId: access.user._id,
      createdAt: Date.now(),
    });
    await writeAudit(ctx, {
      tenantId,
      actorUserId: access.user._id,
      action: "api.key_created",
      entityTable: "apiKeys",
      entityId: keyId,
      afterJson: JSON.stringify({ name, scopes }),
    });
    // The only time the full key is returned.
    return { keyId, key };
  },
});

export const revokeKey = mutation({
  args: { keyId: v.id("apiKeys") },
  handler: async (ctx, args) => {
    const access = await requirePermission(ctx, "admin.access");
    const row = await ctx.db.get(args.keyId);
    if (!row || row.tenantId !== access.company._id) throw itamError("NOT_FOUND", "Key was not found.");
    await ctx.db.patch(row._id, { revokedAt: Date.now() });
    await writeAudit(ctx, { tenantId: row.tenantId, actorUserId: access.user._id, action: "api.key_revoked", entityTable: "apiKeys", entityId: row._id });
    return { ok: true };
  },
});

/** Checks a key for one request: active, module on, and within the per-minute limit. */
export const authorize = internalMutation({
  args: { keyHash: v.string() },
  handler: async (ctx, args): Promise<{ ok: true; tenantId: Id<"tenants">; scopes: string[] } | { ok: false; status: number; message: string }> => {
    const row = await ctx.db
      .query("apiKeys")
      .withIndex("by_hash", (q) => q.eq("keyHash", args.keyHash))
      .first();
    if (!row || row.revokedAt) return { ok: false, status: 401, message: "Invalid API key." };
    const company = await ctx.db.get(row.tenantId);
    if (!company || company.status !== "active" || !hasFeature(await loadModules(ctx, row.tenantId), "api")) {
      return { ok: false, status: 403, message: "The API is not turned on for this company." };
    }
    const now = Date.now();
    const sameWindow = row.windowStart !== undefined && now - row.windowStart < 60_000;
    const count = sameWindow ? (row.windowCount ?? 0) + 1 : 1;
    if (count > API_RATE_PER_MINUTE) return { ok: false, status: 429, message: "Too many requests. Slow down to 120 a minute." };
    await ctx.db.patch(row._id, { windowStart: sameWindow ? row.windowStart : now, windowCount: count, lastUsedAt: now });
    return { ok: true, tenantId: row.tenantId, scopes: row.scopes };
  },
});

/* ----------------------------------- reading ---------------------------------- */

const RESOURCE_SCOPE: Record<string, ApiScope> = {
  assets: "assets.read",
  people: "people.read",
  stock: "inventory.read",
  licenses: "licenses.read",
  contracts: "contracts.read",
};

async function presentAsset(ctx: QueryCtx, asset: Doc<"assets">) {
  const category = await ctx.db.get(asset.categoryId);
  const location = asset.locationId ? await ctx.db.get(asset.locationId) : null;
  const holderUser = asset.assigneeId ? await ctx.db.get(asset.assigneeId) : null;
  const holderPerson = !holderUser && asset.assigneePersonId ? await ctx.db.get(asset.assigneePersonId) : null;
  const serials = await ctx.db
    .query("assetSerials")
    .withIndex("by_asset", (q) => q.eq("assetId", asset._id))
    .take(10);
  return {
    id: asset._id,
    assetTag: asset.assetTag,
    name: asset.name,
    make: asset.make ?? null,
    model: asset.model ?? null,
    status: asset.status,
    condition: asset.condition,
    category: category?.name ?? null,
    location: location?.name ?? null,
    holder: holderUser
      ? { name: holderUser.displayName, email: holderUser.email ?? null }
      : holderPerson
        ? { name: holderPerson.displayName, email: holderPerson.mail ?? holderPerson.userPrincipalName ?? null }
        : null,
    serials: serials.map((row) => row.serialRaw),
    purchaseDate: asset.purchaseDate ?? null,
    purchaseCostMinor: asset.purchaseCostMinor ?? null,
    purchaseCurrency: asset.purchaseCurrency ?? null,
    warrantyExpiresAt: asset.warrantyExpiresAt ? new Date(asset.warrantyExpiresAt).toISOString() : null,
    costCenter: asset.costCenter ?? null,
    archived: asset.isArchived,
    updatedAt: new Date(asset.updatedAt).toISOString(),
  };
}

export const read = internalQuery({
  args: {
    tenantId: v.id("tenants"),
    scopes: v.array(v.string()),
    resource: v.string(),
    id: v.optional(v.string()),
    cursor: v.optional(v.string()),
    limit: v.optional(v.number()),
    archived: v.optional(v.boolean()),
  },
  handler: async (ctx, args): Promise<{ status: number; body: unknown }> => {
    const scope = RESOURCE_SCOPE[args.resource];
    if (!scope) return { status: 404, body: { error: "Unknown resource." } };
    if (!args.scopes.includes(scope)) return { status: 403, body: { error: `This key cannot read ${args.resource}.` } };
    const modules = await loadModules(ctx, args.tenantId);
    if ((args.resource === "licenses" && !hasFeature(modules, "licenses")) || (args.resource === "contracts" && !hasFeature(modules, "contracts"))) {
      return { status: 404, body: { error: `${args.resource} are turned off for this company.` } };
    }
    if (args.resource === "stock" && !hasFeature(modules, "inventory")) return { status: 404, body: { error: "Inventory is turned off." } };
    const numItems = Math.max(1, Math.min(API_PAGE_MAX, Math.floor(args.limit ?? 50)));
    const paginationOpts = { numItems, cursor: args.cursor ?? null };
    const tenantId = args.tenantId;

    if (args.resource === "assets") {
      if (args.id) {
        const asset = await ctx.db
          .query("assets")
          .withIndex("by_company_and_tag", (q) => q.eq("tenantId", tenantId).eq("assetTag", args.id!.toUpperCase()))
          .first();
        return asset ? { status: 200, body: await presentAsset(ctx, asset) } : { status: 404, body: { error: "Asset was not found." } };
      }
      const page = await ctx.db
        .query("assets")
        .withIndex("by_company_and_archived", (q) => q.eq("tenantId", tenantId).eq("isArchived", args.archived ?? false))
        .paginate(paginationOpts);
      const data = [];
      for (const asset of page.page) data.push(await presentAsset(ctx, asset));
      return { status: 200, body: { data, nextCursor: page.isDone ? null : page.continueCursor } };
    }
    if (args.resource === "people") {
      const page = await ctx.db
        .query("directoryPeople")
        .withIndex("by_tenant", (q) => q.eq("tenantId", tenantId))
        .paginate(paginationOpts);
      return {
        status: 200,
        body: {
          data: page.page
            .filter((row) => !row.excluded)
            .map((row) => ({
              id: row._id,
              displayName: row.displayName,
              email: row.mail ?? null,
              userPrincipalName: row.userPrincipalName ?? null,
              jobTitle: row.jobTitle ?? null,
              department: row.department ?? null,
              status: row.status,
            })),
          nextCursor: page.isDone ? null : page.continueCursor,
        },
      };
    }
    if (args.resource === "stock") {
      const page = await ctx.db
        .query("stockItems")
        .withIndex("by_company_and_archived", (q) => q.eq("tenantId", tenantId).eq("isArchived", args.archived ?? false))
        .paginate(paginationOpts);
      const data = [];
      for (const item of page.page) {
        const balances = await ctx.db
          .query("stockBalances")
          .withIndex("by_item_and_location", (q) => q.eq("stockItemId", item._id))
          .take(200);
        data.push({
          id: item._id,
          sku: item.sku,
          name: item.name,
          unit: item.unit ?? null,
          reorderPoint: item.reorderPoint ?? null,
          onHand: balances.reduce((sum, row) => sum + row.quantity, 0),
        });
      }
      return { status: 200, body: { data, nextCursor: page.isDone ? null : page.continueCursor } };
    }
    if (args.resource === "licenses") {
      const page = await ctx.db
        .query("softwareLicenses")
        .withIndex("by_company_and_archived", (q) => q.eq("tenantId", tenantId).eq("isArchived", args.archived ?? false))
        .paginate(paginationOpts);
      const data = [];
      for (const license of page.page) {
        const seats = await ctx.db.query("licenseSeats").withIndex("by_license", (q) => q.eq("licenseId", license._id)).take(5000);
        data.push({
          id: license._id,
          name: license.name,
          vendor: license.vendor ?? null,
          kind: license.kind,
          seats: license.seats ?? null,
          seatsUsed: seats.length,
          renewalDay: license.renewalDay ?? null,
          autoRenews: license.autoRenews,
          costMinor: license.costMinor ?? null,
          currency: license.currency ?? null,
          billing: license.billing ?? null,
        });
      }
      return { status: 200, body: { data, nextCursor: page.isDone ? null : page.continueCursor } };
    }
    const page = await ctx.db
      .query("contracts")
      .withIndex("by_company_and_archived", (q) => q.eq("tenantId", tenantId).eq("isArchived", args.archived ?? false))
      .paginate(paginationOpts);
    return {
      status: 200,
      body: {
        data: page.page.map((contract) => ({
          id: contract._id,
          name: contract.name,
          vendor: contract.vendor ?? null,
          kind: contract.kind,
          reference: contract.reference ?? null,
          startDay: contract.startDay ?? null,
          endDay: contract.endDay ?? null,
          noticeDays: contract.noticeDays ?? null,
          autoRenews: contract.autoRenews,
        })),
        nextCursor: page.isDone ? null : page.continueCursor,
      },
    };
  },
});

/* ---------------------------------- webhooks ---------------------------------- */

export const listWebhooks = query({
  args: {},
  handler: async (ctx) => {
    const access = await requireApiAdmin(ctx);
    const rows = await ctx.db
      .query("webhookEndpoints")
      .withIndex("by_company", (q) => q.eq("tenantId", access.company._id))
      .take(WEBHOOKS_MAX + 5);
    const endpoints = [];
    for (const row of rows) {
      const recent = await ctx.db
        .query("webhookDeliveries")
        .withIndex("by_endpoint_and_created", (q) => q.eq("endpointId", row._id))
        .order("desc")
        .take(10);
      endpoints.push({
        id: row._id,
        url: row.url,
        events: row.events,
        enabled: row.enabled,
        description: row.description ?? null,
        consecutiveFailures: row.consecutiveFailures,
        lastDeliveryAt: row.lastDeliveryAt ?? null,
        recent: recent.map((delivery) => ({
          id: delivery._id,
          event: delivery.event,
          status: delivery.status,
          attempts: delivery.attempts,
          responseStatus: delivery.responseStatus ?? null,
          error: delivery.error ?? null,
          createdAt: delivery.createdAt,
        })),
      });
    }
    return { endpoints };
  },
});

export const createWebhook = mutation({
  args: { url: v.string(), events: v.array(v.string()), description: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const access = await requireApiAdmin(ctx);
    const tenantId = access.company._id;
    const url = cleanWebhookUrl(args.url);
    if (!url) throw itamError("BAD_REQUEST", "The URL must be https on a public address.");
    const events = [...new Set(args.events)];
    if (events.length === 0 || !events.every((event) => (WEBHOOK_EVENTS as readonly string[]).includes(event))) {
      throw itamError("BAD_REQUEST", "Choose at least one event.");
    }
    const existing = await ctx.db.query("webhookEndpoints").withIndex("by_company", (q) => q.eq("tenantId", tenantId)).take(WEBHOOKS_MAX + 1);
    if (existing.length >= WEBHOOKS_MAX) throw itamError("BAD_REQUEST", `A company can have at most ${WEBHOOKS_MAX} webhooks.`);
    const secret = `whsec_${randomToken(32)}`;
    const endpointId = await ctx.db.insert("webhookEndpoints", {
      tenantId,
      url,
      secret,
      events,
      enabled: true,
      description: args.description?.trim().slice(0, 120) || undefined,
      createdByUserId: access.user._id,
      createdAt: Date.now(),
      consecutiveFailures: 0,
    });
    await writeAudit(ctx, {
      tenantId,
      actorUserId: access.user._id,
      action: "api.webhook_created",
      entityTable: "webhookEndpoints",
      entityId: endpointId,
      afterJson: JSON.stringify({ url, events }),
    });
    // The signing secret is shown once.
    return { endpointId, secret };
  },
});

export const updateWebhook = mutation({
  args: { endpointId: v.id("webhookEndpoints"), enabled: v.boolean(), events: v.array(v.string()) },
  handler: async (ctx, args) => {
    const access = await requireApiAdmin(ctx);
    const row = await ctx.db.get(args.endpointId);
    if (!row || row.tenantId !== access.company._id) throw itamError("NOT_FOUND", "Webhook was not found.");
    const events = [...new Set(args.events)];
    if (events.length === 0 || !events.every((event) => (WEBHOOK_EVENTS as readonly string[]).includes(event))) {
      throw itamError("BAD_REQUEST", "Choose at least one event.");
    }
    await ctx.db.patch(row._id, { enabled: args.enabled, events, ...(args.enabled && !row.enabled ? { consecutiveFailures: 0 } : {}) });
    return { ok: true };
  },
});

export const deleteWebhook = mutation({
  args: { endpointId: v.id("webhookEndpoints") },
  handler: async (ctx, args) => {
    const access = await requirePermission(ctx, "admin.access");
    const row = await ctx.db.get(args.endpointId);
    if (!row || row.tenantId !== access.company._id) throw itamError("NOT_FOUND", "Webhook was not found.");
    for (const delivery of await ctx.db
      .query("webhookDeliveries")
      .withIndex("by_endpoint_and_created", (q) => q.eq("endpointId", row._id))
      .take(500)) {
      await ctx.db.delete(delivery._id);
    }
    await ctx.db.delete(row._id);
    await writeAudit(ctx, { tenantId: row.tenantId, actorUserId: access.user._id, action: "api.webhook_deleted", entityTable: "webhookEndpoints", entityId: row._id });
    return { ok: true };
  },
});

export const sendTest = mutation({
  args: { endpointId: v.id("webhookEndpoints") },
  handler: async (ctx, args) => {
    const access = await requireApiAdmin(ctx);
    const row = await ctx.db.get(args.endpointId);
    if (!row || row.tenantId !== access.company._id) throw itamError("NOT_FOUND", "Webhook was not found.");
    await queueDeliveries(ctx, row.tenantId, [row._id], "ping", { occurredAt: new Date().toISOString(), data: { message: "Test from Nidus" } });
    return { ok: true };
  },
});

export const deliveryMaterial = internalQuery({
  args: { deliveryId: v.id("webhookDeliveries") },
  handler: async (ctx, args) => {
    const delivery = await ctx.db.get(args.deliveryId);
    if (!delivery || delivery.status !== "pending") return null;
    const endpoint = await ctx.db.get(delivery.endpointId);
    if (!endpoint || !endpoint.enabled) return null;
    return { url: endpoint.url, secret: endpoint.secret, payloadJson: delivery.payloadJson, event: delivery.event, attempts: delivery.attempts };
  },
});

export const recordAttempt = internalMutation({
  args: { deliveryId: v.id("webhookDeliveries"), ok: v.boolean(), responseStatus: v.optional(v.number()), error: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const delivery = await ctx.db.get(args.deliveryId);
    if (!delivery) return null;
    const endpoint = await ctx.db.get(delivery.endpointId);
    const attempts = delivery.attempts + 1;
    const now = Date.now();
    if (args.ok) {
      await ctx.db.patch(delivery._id, { status: "sent", attempts, responseStatus: args.responseStatus, error: undefined, deliveredAt: now });
      if (endpoint) await ctx.db.patch(endpoint._id, { consecutiveFailures: 0, lastDeliveryAt: now });
      return null;
    }
    const retryIn = webhookRetryDelay(attempts);
    await ctx.db.patch(delivery._id, {
      status: retryIn === null ? "failed" : "pending",
      attempts,
      responseStatus: args.responseStatus,
      error: args.error?.slice(0, 200),
    });
    if (endpoint) {
      const failures = endpoint.consecutiveFailures + 1;
      await ctx.db.patch(endpoint._id, { consecutiveFailures: failures, ...(failures >= DISABLE_AFTER_FAILURES ? { enabled: false } : {}) });
    }
    if (retryIn !== null) await ctx.scheduler.runAfter(retryIn * 1000, internal.publicApi.deliver, { deliveryId: delivery._id });
    return null;
  },
});

export async function signWebhook(secret: string, timestamp: number, body: string) {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const mac = new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(`${timestamp}.${body}`)));
  return [...mac].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

export const deliver = internalAction({
  args: { deliveryId: v.id("webhookDeliveries") },
  handler: async (ctx, args) => {
    const material = await ctx.runQuery(internal.publicApi.deliveryMaterial, args);
    if (!material) return null;
    const timestamp = Math.floor(Date.now() / 1000);
    try {
      const response = await fetch(material.url, {
        method: "POST",
        redirect: "manual",
        signal: AbortSignal.timeout(DELIVERY_TIMEOUT_MS),
        headers: {
          "Content-Type": "application/json",
          "User-Agent": "Nidus-Webhooks/1",
          "Nidus-Event": material.event,
          "Nidus-Delivery": args.deliveryId,
          "Nidus-Signature": `t=${timestamp},v1=${await signWebhook(material.secret, timestamp, material.payloadJson)}`,
        },
        body: material.payloadJson,
      });
      await ctx.runMutation(internal.publicApi.recordAttempt, {
        deliveryId: args.deliveryId,
        ok: response.status >= 200 && response.status < 300,
        responseStatus: response.status,
        ...(response.ok ? {} : { error: `HTTP ${response.status}` }),
      });
    } catch (error) {
      await ctx.runMutation(internal.publicApi.recordAttempt, {
        deliveryId: args.deliveryId,
        ok: false,
        error: error instanceof Error ? error.message : "Request failed",
      });
    }
    return null;
  },
});

/** Daily: drop deliveries older than 30 days. */
export const pruneDeliveries = internalMutation({
  args: {},
  handler: async (ctx) => {
    const old = await ctx.db
      .query("webhookDeliveries")
      .withIndex("by_created", (q) => q.lt("createdAt", Date.now() - 30 * 86_400_000))
      .take(500);
    for (const row of old) await ctx.db.delete(row._id);
    return { deleted: old.length };
  },
});
