import {
  appStoreSubscriptionIsLive,
  canAddUser,
  overageBilled,
  paidPlan,
  playSubscriptionIsLive,
  stripeSubscriptionIsLive,
  type PlanKey,
  entitlementMissingMessage,
  entitlementsFor,
  legacyEntitlements,
  NONPROFIT_DEFAULT_PERCENT,
  NONPROFIT_ENABLED,
  userCapMessage,
  type BillingGrant,
  type BillingState,
  type Entitlement,
  type Entitlements,
} from "@itam/shared";
import { internal } from "../_generated/api";
import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import { itamError } from "./errors";
import { ssoAddonEnabled } from "./sso";

type Reader = QueryCtx | MutationCtx;

/** Grants read per company. Old closed ones stay as history; this is plenty. */
const GRANT_SCAN = 100;
/** Same bound the old user ceiling used. */
const USER_SCAN = 5000;
/** A create schedules a recount once the last count is this close to the cap. */
const RECOUNT_RATIO = 0.85;

export async function loadBillingRow(ctx: Reader, tenantId: Id<"tenants">) {
  return await ctx.db
    .query("companyBilling")
    .withIndex("by_tenant", (q) => q.eq("tenantId", tenantId))
    .unique();
}

export async function loadGrantRows(ctx: Reader, tenantId: Id<"tenants">) {
  return await ctx.db
    .query("billingGrants")
    .withIndex("by_tenant", (q) => q.eq("tenantId", tenantId))
    .order("desc")
    .take(GRANT_SCAN);
}

export function billingState(row: Doc<"companyBilling">): BillingState {
  return {
    plan: row.plan,
    interval: row.interval,
    addons: row.addons,
    status: row.status,
    trialEndsAt: row.trialEndsAt ?? null,
    currentPeriodEnd: row.currentPeriodEnd ?? null,
    customAssetCap: row.customAssetCap ?? null,
    customUserCap: row.customUserCap ?? null,
    nonprofit: NONPROFIT_ENABLED && row.nonprofit
      ? { percent: row.nonprofit.percent ?? null, expiresAt: row.nonprofit.expiresAt ?? null }
      : null,
  };
}

export function stripeIsLive(row: Doc<"companyBilling">) {
  return Boolean(row.stripeSubscriptionId && stripeSubscriptionIsLive(row.stripeStatus));
}

export function appleIsLive(row: Doc<"companyBilling">) {
  return Boolean(row.appleOriginalTransactionId && appStoreSubscriptionIsLive(row.appleStatus));
}

export function playIsLive(row: Doc<"companyBilling">) {
  return Boolean(row.playPurchaseToken && playSubscriptionIsLive(row.playStatus));
}

/** Pay-per-asset overage applies: Stripe-billed, not trialing, a plan with overage, no plan grant above it. */
export function overageIsBilled(row: Doc<"companyBilling">, effectivePlan: PlanKey | null) {
  return overageBilled({
    stripeLive: stripeIsLive(row),
    appleLive: appleIsLive(row) || playIsLive(row),
    status: row.status,
    paidPlan: paidPlan(billingState(row)),
    effectivePlan,
  });
}

export function grantInput(row: Doc<"billingGrants">): BillingGrant {
  return {
    kind: row.kind,
    plan: row.plan ?? null,
    addon: row.addon ?? null,
    endsAt: row.endsAt ?? null,
    closedAt: row.closedAt ?? null,
  };
}

/**
 * What a company may use right now. No billing row means a legacy company:
 * unlimited, every integration, and SSO as its old add-on flag says.
 */
export async function companyEntitlements(ctx: Reader, company: Doc<"tenants">, now = Date.now()): Promise<Entitlements> {
  const row = await loadBillingRow(ctx, company._id);
  if (!row) return legacyEntitlements(ssoAddonEnabled(company));
  const grants = await loadGrantRows(ctx, company._id);
  return entitlementsFor(billingState(row), grants.map(grantInput), now);
}

export async function entitlementsForTenant(ctx: Reader, tenantId: Id<"tenants">, now = Date.now()) {
  const company = await ctx.db.get(tenantId);
  return company ? await companyEntitlements(ctx, company, now) : null;
}

export async function hasEntitlement(ctx: Reader, company: Doc<"tenants">, entitlement: Entitlement) {
  return (await companyEntitlements(ctx, company)).has[entitlement];
}

/** Throws the upgrade message when the company's plan does not include it. */
export async function requireEntitlement(ctx: Reader, company: Doc<"tenants">, entitlement: Entitlement) {
  const entitlements = await companyEntitlements(ctx, company);
  if (!entitlements.has[entitlement]) {
    throw itamError("FORBIDDEN", entitlementMissingMessage(entitlement));
  }
  return entitlements;
}

/**
 * `tenants.ssoAddonEnabled` mirrors the SSO entitlement for a company on a
 * plan, so the sign-in code keeps one synchronous check. Call after every
 * billing or grant change. A legacy company is left alone.
 */
export async function syncSsoMirror(ctx: MutationCtx, tenantId: Id<"tenants">, now = Date.now()) {
  const company = await ctx.db.get(tenantId);
  if (!company) return;
  const row = await loadBillingRow(ctx, tenantId);
  if (!row) return;
  const grants = await loadGrantRows(ctx, tenantId);
  const sso = entitlementsFor(billingState(row), grants.map(grantInput), now).has.sso;
  if (company.ssoAddonEnabled !== sso) {
    await ctx.db.patch(tenantId, { ssoAddonEnabled: sso, updatedAt: now });
  }
}

export async function nonprofitDefaultPercent(ctx: Reader) {
  const row = await ctx.db
    .query("platformSettings")
    .withIndex("by_key", (q) => q.eq("key", "global"))
    .unique();
  return row?.nonprofitDiscountPercent ?? NONPROFIT_DEFAULT_PERCENT;
}

export async function countActiveUsers(ctx: Reader, tenantId: Id<"tenants">) {
  const rows = await ctx.db
    .query("users")
    .withIndex("by_tenant", (q) => q.eq("tenantId", tenantId))
    .take(USER_SCAN);
  return rows.filter((user) => !user.isArchived && user.accountEnabled).length;
}

/**
 * The user cap (Free 1, Starter 5) blocks a new invite with an upgrade
 * prompt. Existing users are never touched.
 */
export async function assertCanAddUser(ctx: Reader, tenantId: Id<"tenants">) {
  const entitlements = await entitlementsForTenant(ctx, tenantId);
  if (!entitlements || entitlements.userCap === null) return;
  if (!canAddUser(await countActiveUsers(ctx, tenantId), entitlements.userCap)) {
    throw itamError("FORBIDDEN", userCapMessage(entitlements.userCap, entitlements.plan));
  }
}

/**
 * Asset caps are soft: this never throws. After assets are created it asks
 * for a recount when the company is near its cap, so the banner and the
 * 30-day allowance start on time. Far from the cap the hourly recount does.
 */
export async function noteAssetsCreated(ctx: MutationCtx, tenantId: Id<"tenants">, created = 1) {
  const row = await loadBillingRow(ctx, tenantId);
  if (!row) return;
  const entitlements = await entitlementsForTenant(ctx, tenantId);
  const cap = entitlements?.assetCap ?? null;
  if (cap === null) return;
  const known = row.assetCount;
  if (known !== undefined && known + created < cap * RECOUNT_RATIO) return;
  await ctx.scheduler.runAfter(0, internal.billing.refreshUsage, { tenantId });
}
