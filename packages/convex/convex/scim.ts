/**
 * SCIM 2.0 provisioning (module `scim`): an identity provider (Okta, Entra
 * ID, OneLogin) creates, updates, disables and removes directory people.
 *
 * - Admins create a bearer token (shown once, SHA-256 stored).
 * - The web Worker proxies https://<site>/scim/v2/* to http.ts, which calls
 *   `authorize` and then the user functions here.
 * - SCIM users are `directoryPeople` rows whose `entraObjectId` is
 *   `scim:<externalId>`, so Graph sync never sweeps them. `active: false`
 *   disables a person and DELETE marks them departed (never deleted), which
 *   starts offboarding like directory sync does. A new active user starts
 *   onboarding.
 */
import { v } from "convex/values";
import { bytesToBase64Url, sha256Hex } from "@itam/shared";
import type { Doc, Id } from "./_generated/dataModel";
import { internalMutation, internalQuery, mutation, query, type MutationCtx, type QueryCtx } from "./_generated/server";
import { requirePermission } from "./lib/access";
import { writeAudit } from "./lib/audit";
import { markDeparted, markDisabled, peopleSearchText } from "./lib/directoryPeople";
import { itamError } from "./lib/errors";
import { assertFeature, hasFeature, loadModules } from "./lib/features";
import { startFromDirectory } from "./lib/lifecycle";
import {
  SCIM_LIST_SCHEMA,
  SCIM_MAX_COUNT,
  applyScimPatch,
  inputFromPerson,
  parseScimUser,
  presentScimUser,
  scimError,
  type ScimUserInput,
} from "./lib/scimModel";

const TOKEN_PREFIX = "scim_";

/* ----------------------------------- tokens ----------------------------------- */

async function requireScimAdmin(ctx: Parameters<typeof requirePermission>[0]) {
  const access = await requirePermission(ctx, "admin.access");
  assertFeature(await loadModules(ctx, access.company._id), "scim");
  return access;
}

export const listTokens = query({
  args: {},
  handler: async (ctx) => {
    const access = await requireScimAdmin(ctx);
    const rows = await ctx.db.query("scimTokens").withIndex("by_company", (q) => q.eq("tenantId", access.company._id)).take(20);
    return {
      tokens: rows
        .filter((row) => !row.revokedAt)
        .map((row) => ({ id: row._id, prefix: row.prefix, createdAt: row.createdAt, lastUsedAt: row.lastUsedAt ?? null })),
    };
  },
});

export const createToken = mutation({
  args: {},
  handler: async (ctx) => {
    const access = await requireScimAdmin(ctx);
    const bytes = new Uint8Array(32);
    crypto.getRandomValues(bytes);
    const token = `${TOKEN_PREFIX}${bytesToBase64Url(bytes)}`;
    const tokenId = await ctx.db.insert("scimTokens", {
      tenantId: access.company._id,
      prefix: token.slice(0, TOKEN_PREFIX.length + 6),
      tokenHash: await sha256Hex(new TextEncoder().encode(token)),
      createdByUserId: access.user._id,
      createdAt: Date.now(),
    });
    await writeAudit(ctx, { tenantId: access.company._id, actorUserId: access.user._id, action: "scim.token_created", entityTable: "scimTokens", entityId: tokenId });
    return { tokenId, token };
  },
});

export const revokeToken = mutation({
  args: { tokenId: v.id("scimTokens") },
  handler: async (ctx, args) => {
    const access = await requirePermission(ctx, "admin.access");
    const row = await ctx.db.get(args.tokenId);
    if (!row || row.tenantId !== access.company._id) throw itamError("NOT_FOUND", "Token was not found.");
    await ctx.db.patch(row._id, { revokedAt: Date.now() });
    await writeAudit(ctx, { tenantId: row.tenantId, actorUserId: access.user._id, action: "scim.token_revoked", entityTable: "scimTokens", entityId: row._id });
    return { ok: true };
  },
});

export const authorize = internalMutation({
  args: { tokenHash: v.string() },
  handler: async (ctx, args): Promise<{ ok: true; tenantId: Id<"tenants"> } | { ok: false; status: number; detail: string }> => {
    const row = await ctx.db.query("scimTokens").withIndex("by_hash", (q) => q.eq("tokenHash", args.tokenHash)).first();
    if (!row || row.revokedAt) return { ok: false, status: 401, detail: "Invalid SCIM token." };
    const company = await ctx.db.get(row.tenantId);
    if (!company || company.status !== "active" || !hasFeature(await loadModules(ctx, row.tenantId), "scim")) {
      return { ok: false, status: 403, detail: "SCIM provisioning is not turned on for this company." };
    }
    if (!row.lastUsedAt || Date.now() - row.lastUsedAt > 60_000) await ctx.db.patch(row._id, { lastUsedAt: Date.now() });
    return { ok: true, tenantId: row.tenantId };
  },
});

/* ----------------------------------- mapping ---------------------------------- */

/* ------------------------------------ users ------------------------------------ */

async function loadScimPerson(ctx: QueryCtx | MutationCtx, tenantId: Id<"tenants">, id: string) {
  const personId = ctx.db.normalizeId("directoryPeople", id);
  const person = personId ? await ctx.db.get(personId) : null;
  return person && person.tenantId === tenantId && person.entraObjectId.startsWith("scim:") ? person : null;
}

export const listUsers = internalQuery({
  args: { tenantId: v.id("tenants"), baseUrl: v.string(), filter: v.optional(v.string()), startIndex: v.optional(v.number()), count: v.optional(v.number()) },
  handler: async (ctx, args) => {
    const count = Math.max(0, Math.min(SCIM_MAX_COUNT, Math.floor(args.count ?? SCIM_MAX_COUNT)));
    const startIndex = Math.max(1, Math.floor(args.startIndex ?? 1));
    let rows: Doc<"directoryPeople">[];
    const match = args.filter ? /^\s*(userName|externalId)\s+eq\s+"([^"]*)"\s*$/i.exec(args.filter) : null;
    if (args.filter && !match) return scimError(400, "Only userName eq and externalId eq filters are supported.", "invalidFilter");
    if (match && match[1]!.toLowerCase() === "username") {
      rows = await ctx.db
        .query("directoryPeople")
        .withIndex("by_tenant_and_upn", (q) => q.eq("tenantId", args.tenantId).eq("userPrincipalName", match[2]!.toLowerCase()))
        .take(10);
    } else if (match) {
      rows = await ctx.db
        .query("directoryPeople")
        .withIndex("by_tenant_and_object", (q) => q.eq("tenantId", args.tenantId).eq("entraObjectId", `scim:${match[2]}`))
        .take(10);
    } else {
      rows = await ctx.db.query("directoryPeople").withIndex("by_tenant", (q) => q.eq("tenantId", args.tenantId)).take(5000);
    }
    const scimRows = rows.filter((row) => row.entraObjectId.startsWith("scim:") && row.status !== "departed");
    const page = scimRows.slice(startIndex - 1, startIndex - 1 + count);
    return {
      status: 200,
      body: {
        schemas: [SCIM_LIST_SCHEMA],
        totalResults: scimRows.length,
        startIndex,
        itemsPerPage: page.length,
        Resources: page.map((row) => presentScimUser(row, args.baseUrl)),
      },
    };
  },
});

export const getUser = internalQuery({
  args: { tenantId: v.id("tenants"), baseUrl: v.string(), id: v.string() },
  handler: async (ctx, args) => {
    const person = await loadScimPerson(ctx, args.tenantId, args.id);
    if (!person || person.status === "departed") return scimError(404, "User not found.");
    return { status: 200, body: presentScimUser(person, args.baseUrl) };
  },
});

async function writePerson(
  ctx: MutationCtx,
  tenantId: Id<"tenants">,
  existing: Doc<"directoryPeople"> | null,
  input: ScimUserInput,
  now: number,
) {
  const userName = input.userName?.toLowerCase();
  if (!userName) return { error: scimError(400, "userName is required.", "invalidValue") };
  const clash = await ctx.db
    .query("directoryPeople")
    .withIndex("by_tenant_and_upn", (q) => q.eq("tenantId", tenantId).eq("userPrincipalName", userName))
    .take(5);
  if (clash.some((row) => row._id !== existing?._id && row.entraObjectId.startsWith("scim:") && row.status !== "departed")) {
    return { error: scimError(409, "A user with that userName already exists.", "uniqueness") };
  }
  const displayName =
    input.displayName ?? ([input.givenName, input.familyName].filter(Boolean).join(" ") || input.email || userName);
  const fields = {
    displayName,
    userPrincipalName: userName,
    mail: input.email ?? existing?.mail,
    jobTitle: input.title,
    department: input.department,
    employeeId: input.employeeNumber,
    costCenter: input.costCenter,
    accountEnabled: input.active !== false,
    lastSyncedAt: now,
    directoryValues: { displayName, jobTitle: input.title, department: input.department, costCenter: input.costCenter },
    updatedAt: now,
  };
  const searchText = peopleSearchText(fields);
  if (existing) {
    const wasActive = existing.status === "active";
    await ctx.db.patch(existing._id, {
      ...fields,
      searchText,
      ...(input.externalId ? { entraObjectId: `scim:${input.externalId}` } : {}),
      ...(input.active !== false && !wasActive ? { status: "active" as const, departedAt: undefined, departedWithAssets: undefined } : {}),
    });
    const fresh = (await ctx.db.get(existing._id))!;
    if (input.active === false && wasActive) await markDisabled(ctx, fresh, now);
    return { person: (await ctx.db.get(existing._id))! };
  }
  const personId = await ctx.db.insert("directoryPeople", {
    tenantId,
    entraObjectId: `scim:${input.externalId ?? crypto.randomUUID()}`,
    ...fields,
    searchText,
    userType: "Member",
    status: input.active === false ? "disabled" : "active",
    excluded: false,
    overrides: {},
    createdAt: now,
  });
  const person = (await ctx.db.get(personId))!;
  if (person.status === "active") await startFromDirectory(ctx, person, "onboarding", now);
  return { person };
}

export const createUser = internalMutation({
  args: { tenantId: v.id("tenants"), baseUrl: v.string(), body: v.any() },
  handler: async (ctx, args) => {
    const input = parseScimUser(args.body);
    if (input.externalId) {
      const existing = await ctx.db
        .query("directoryPeople")
        .withIndex("by_tenant_and_object", (q) => q.eq("tenantId", args.tenantId).eq("entraObjectId", `scim:${input.externalId}`))
        .first();
      if (existing && existing.status !== "departed") return scimError(409, "A user with that externalId already exists.", "uniqueness");
    }
    const result = await writePerson(ctx, args.tenantId, null, input, Date.now());
    if ("error" in result) return result.error!;
    await writeAudit(ctx, { tenantId: args.tenantId, action: "scim.user_created", entityTable: "directoryPeople", entityId: result.person._id, afterJson: JSON.stringify({ userName: input.userName }) });
    return { status: 201, body: presentScimUser(result.person, args.baseUrl) };
  },
});

export const replaceUser = internalMutation({
  args: { tenantId: v.id("tenants"), baseUrl: v.string(), id: v.string(), body: v.any() },
  handler: async (ctx, args) => {
    const person = await loadScimPerson(ctx, args.tenantId, args.id);
    if (!person) return scimError(404, "User not found.");
    const result = await writePerson(ctx, args.tenantId, person, parseScimUser(args.body), Date.now());
    if ("error" in result) return result.error!;
    return { status: 200, body: presentScimUser(result.person, args.baseUrl) };
  },
});

export const patchUser = internalMutation({
  args: { tenantId: v.id("tenants"), baseUrl: v.string(), id: v.string(), body: v.any() },
  handler: async (ctx, args) => {
    const person = await loadScimPerson(ctx, args.tenantId, args.id);
    if (!person) return scimError(404, "User not found.");
    const body = args.body && typeof args.body === "object" ? (args.body as Record<string, unknown>) : {};
    const next = applyScimPatch(inputFromPerson(person), body.Operations);
    const result = await writePerson(ctx, args.tenantId, person, next, Date.now());
    if ("error" in result) return result.error!;
    return { status: 200, body: presentScimUser(result.person, args.baseUrl) };
  },
});

export const deleteUser = internalMutation({
  args: { tenantId: v.id("tenants"), id: v.string() },
  handler: async (ctx, args) => {
    const person = await loadScimPerson(ctx, args.tenantId, args.id);
    if (!person || person.status === "departed") return scimError(404, "User not found.");
    await markDeparted(ctx, person, Date.now());
    return { status: 204, body: null };
  },
});
