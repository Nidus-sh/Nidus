import type { Permission } from "@itam/shared";
import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import { requireAnyPermission, requirePermission } from "./access";
import { itamError } from "./errors";

type Reader = QueryCtx | MutationCtx;

/**
 * Location-scoped access (#66). A person with `userLocationScopes` rows
 * works only in those locations and every location under them. No rows
 * means every location, as before. Anyone holding `admin.access` is never
 * scoped. The scope narrows asset and stock permissions; it never adds one.
 */
export type LocationScope =
  | { all: true }
  | { all: false; ids: ReadonlySet<Id<"locations">>; rootIds: Id<"locations">[] };

export const MAX_SCOPE_LOCATIONS = 50;
/** Most locations a scope expands to, roots and descendants together. */
const MAX_SCOPE_EXPANSION = 2000;

type Actor = { user: { _id: Id<"users">; tenantId: Id<"tenants"> }; permissions: readonly string[] };

export async function scopeRows(ctx: Reader, tenantId: Id<"tenants">, userId: Id<"users">) {
  const rows = await ctx.db
    .query("userLocationScopes")
    .withIndex("by_user", (q) => q.eq("userId", userId))
    .take(MAX_SCOPE_LOCATIONS + 1);
  return rows.filter((row) => row.tenantId === tenantId);
}

export async function loadLocationScope(ctx: Reader, actor: Actor): Promise<LocationScope> {
  if (actor.permissions.includes("admin.access" satisfies Permission)) return { all: true };
  const rows = await scopeRows(ctx, actor.user.tenantId, actor.user._id);
  if (rows.length === 0) return { all: true };
  const rootIds = rows.map((row) => row.locationId);
  const ids = new Set<Id<"locations">>();
  const queue = [...rootIds];
  while (queue.length > 0 && ids.size < MAX_SCOPE_EXPANSION) {
    const id = queue.shift()!;
    if (ids.has(id)) continue;
    const location = await ctx.db.get(id);
    if (!location || location.tenantId !== actor.user.tenantId) continue;
    ids.add(id);
    const children = await ctx.db
      .query("locations")
      .withIndex("by_company_and_parent", (q) => q.eq("tenantId", actor.user.tenantId).eq("parentId", id))
      .take(500);
    for (const child of children) queue.push(child._id);
  }
  return { all: false, ids, rootIds };
}

/** requirePermission plus the caller's location scope. */
export async function requireScoped(ctx: Reader, permission: Permission) {
  const access = await requirePermission(ctx, permission);
  return { ...access, scope: await loadLocationScope(ctx, access) };
}

export async function requireAnyScoped(ctx: Reader, permissions: Permission[]) {
  const access = await requireAnyPermission(ctx, permissions);
  return { ...access, scope: await loadLocationScope(ctx, access) };
}

/** An unlocated asset or balance is outside every scope. */
export function inScope(scope: LocationScope, locationId: Id<"locations"> | undefined | null) {
  if (scope.all) return true;
  return Boolean(locationId && scope.ids.has(locationId));
}

type DenialContext = { tenantId: Id<"tenants">; userId: Id<"users">; action: string };

/**
 * A denied write throws, which rolls the mutation back, so the denial cannot
 * land in auditEvents. It is logged with a fixed tag instead, so it shows in
 * the Convex function logs.
 */
function logDenial(denial: DenialContext, locationId: Id<"locations"> | undefined | null) {
  console.warn(
    `location_scope_denied ${JSON.stringify({ ...denial, locationId: locationId ?? null })}`,
  );
}

export function assertInScope(
  scope: LocationScope,
  locationId: Id<"locations"> | undefined | null,
  denial: DenialContext,
  message = "That location is outside the locations you can work in.",
) {
  if (inScope(scope, locationId)) return;
  logDenial(denial, locationId);
  throw itamError("FORBIDDEN", message);
}

/** Company-wide actions (bulk import, export, reports, catalog edits) need an unscoped role. */
export function assertUnscoped(scope: LocationScope, denial: DenialContext, what: string) {
  if (scope.all) return;
  logDenial(denial, null);
  throw itamError("FORBIDDEN", `${what} covers every location, so it needs access to all locations.`);
}

export function denialFor(access: { user: { _id: Id<"users">; tenantId: Id<"tenants"> } }, action: string): DenialContext {
  return { tenantId: access.user.tenantId, userId: access.user._id, action };
}

/** Non-archived and archived assets in scope, read through the location index. */
export async function scopedAssets(
  ctx: Reader,
  tenantId: Id<"tenants">,
  scope: Extract<LocationScope, { all: false }>,
  cap: number,
) {
  const assets: Doc<"assets">[] = [];
  let capped = false;
  for (const locationId of scope.ids) {
    const rows = await ctx.db
      .query("assets")
      .withIndex("by_company_and_location", (q) => q.eq("tenantId", tenantId).eq("locationId", locationId))
      .take(cap - assets.length + 1);
    for (const row of rows) {
      if (assets.length >= cap) {
        capped = true;
        break;
      }
      assets.push(row);
    }
    if (capped) break;
  }
  return { assets, capped };
}

/**
 * True when the asset is in the caller's company but outside their location
 * scope. A missing or other-company asset returns false, so the caller's own
 * not-found handling still applies.
 */
export async function assetOutOfScope(ctx: Reader, actor: Actor, assetId: Id<"assets">) {
  const asset = await ctx.db.get(assetId);
  if (!asset || asset.tenantId !== actor.user.tenantId) return false;
  return !inScope(await loadLocationScope(ctx, actor), asset.locationId);
}
