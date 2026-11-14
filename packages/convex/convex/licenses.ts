/**
 * Software licenses and SaaS seats (module `licenses`). Each license has a
 * seat count (absent = unlimited), a cost per billing period, and a renewal
 * day. Seats are held by a person (account or directory-only, #65) or by a
 * device. A daily cron reminds people who can edit assets once per renewal,
 * RENEWAL_SOON_DAYS before it.
 *
 * Read needs `assets.read`, changes need `assets.write`.
 */
import {
  LICENSE_NAME_MAX,
  LICENSE_SEATS_MAX,
  NOTES_MAX,
  RENEWAL_SOON_DAYS,
  annualCostMinor,
  daysUntil,
  isDay,
  renewalState,
  seatUsage,
} from "@itam/shared";
import { v } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel";
import { internalMutation, mutation, query, type MutationCtx, type QueryCtx } from "./_generated/server";
import { resolveHolder } from "./lib/assignees";
import { writeAudit } from "./lib/audit";
import { itamError } from "./lib/errors";
import { hasFeature, loadModules, requireFeature } from "./lib/features";
import { notifyUsers } from "./lib/notifyFanout";
import { usersWithPermission } from "./lib/permissionHolders";

type Reader = QueryCtx | MutationCtx;

const LIST_CAP = 1000;
const SEAT_CAP = 5000;

const licenseKind = v.union(v.literal("subscription"), v.literal("perpetual"), v.literal("saas"));
const licenseBilling = v.union(v.literal("monthly"), v.literal("yearly"), v.literal("one_time"));

function today() {
  return new Date().toISOString().slice(0, 10);
}

function cleanText(value: string | undefined, max: number) {
  const text = value?.trim();
  return text ? text.slice(0, max) : undefined;
}

async function loadLicense(ctx: Reader, tenantId: Id<"tenants">, licenseId: Id<"softwareLicenses">) {
  const license = await ctx.db.get(licenseId);
  if (!license || license.tenantId !== tenantId) {
    throw itamError("NOT_FOUND", "License was not found.");
  }
  return license;
}

async function seatsOf(ctx: Reader, licenseId: Id<"softwareLicenses">) {
  return await ctx.db
    .query("licenseSeats")
    .withIndex("by_license", (q) => q.eq("licenseId", licenseId))
    .take(SEAT_CAP);
}

function summary(license: Doc<"softwareLicenses">, used: number, day: string) {
  const usage = seatUsage(used, license.seats ?? null);
  return {
    id: license._id,
    name: license.name,
    vendor: license.vendor ?? null,
    kind: license.kind,
    seats: license.seats ?? null,
    seatsUsed: usage.used,
    seatsFree: usage.free,
    overAllocated: usage.over,
    costMinor: license.costMinor ?? null,
    currency: license.currency ?? null,
    billing: license.billing ?? null,
    annualCostMinor: annualCostMinor(license.costMinor, license.billing),
    renewalDay: license.renewalDay ?? null,
    renewalState: renewalState(license.renewalDay, day),
    daysToRenewal: license.renewalDay ? daysUntil(license.renewalDay, day) : null,
    autoRenews: license.autoRenews,
    isArchived: license.isArchived,
  };
}

export const list = query({
  args: { includeArchived: v.optional(v.boolean()) },
  handler: async (ctx, args) => {
    const access = await requireFeature(ctx, "licenses", "assets.read");
    const tenantId = access.company._id;
    const rows = await ctx.db
      .query("softwareLicenses")
      .withIndex("by_company_and_archived", (q) => q.eq("tenantId", tenantId).eq("isArchived", false))
      .take(LIST_CAP);
    if (args.includeArchived) {
      rows.push(
        ...(await ctx.db
          .query("softwareLicenses")
          .withIndex("by_company_and_archived", (q) => q.eq("tenantId", tenantId).eq("isArchived", true))
          .take(LIST_CAP)),
      );
    }
    const day = today();
    const licenses = [];
    for (const row of rows) {
      licenses.push(summary(row, (await seatsOf(ctx, row._id)).length, day));
    }
    licenses.sort((left, right) => left.name.localeCompare(right.name));
    const active = licenses.filter((license) => !license.isArchived);
    return {
      licenses,
      totals: {
        count: active.length,
        renewingSoon: active.filter((license) => license.renewalState === "soon" || license.renewalState === "overdue").length,
        overAllocated: active.filter((license) => license.overAllocated).length,
        // Only sums licenses in the company's most common currency, to avoid mixing.
        ...annualTotal(active),
      },
      canManage: access.permissions.includes("assets.write"),
    };
  },
});

function annualTotal(licenses: Array<{ annualCostMinor: number; currency: string | null }>) {
  const byCurrency = new Map<string, number>();
  for (const license of licenses) {
    if (!license.currency || license.annualCostMinor === 0) continue;
    byCurrency.set(license.currency, (byCurrency.get(license.currency) ?? 0) + license.annualCostMinor);
  }
  let best: [string, number] | null = null;
  for (const entry of byCurrency) {
    if (!best || entry[1] > best[1]) best = entry;
  }
  return { annualCostMinor: best ? best[1] : 0, annualCurrency: best ? best[0] : null, mixedCurrencies: byCurrency.size > 1 };
}

export const get = query({
  args: { licenseId: v.id("softwareLicenses") },
  handler: async (ctx, args) => {
    const access = await requireFeature(ctx, "licenses", "assets.read");
    const tenantId = access.company._id;
    const license = await loadLicense(ctx, tenantId, args.licenseId);
    const seats = await seatsOf(ctx, license._id);
    const owner = license.ownerUserId ? await ctx.db.get(license.ownerUserId) : null;
    const presented = [];
    for (const seat of seats) {
      const asset = seat.assetId ? await ctx.db.get(seat.assetId) : null;
      presented.push({
        id: seat._id,
        holderName: seat.holderName,
        userId: seat.userId ?? null,
        personId: seat.personId ?? null,
        assetId: asset && asset.tenantId === tenantId ? asset._id : null,
        assetTag: asset && asset.tenantId === tenantId ? asset.assetTag : null,
        note: seat.note ?? null,
        assignedAt: seat.assignedAt,
      });
    }
    presented.sort((left, right) => left.holderName.localeCompare(right.holderName));
    return {
      license: {
        ...summary(license, seats.length, today()),
        ownerUserId: owner && owner.tenantId === tenantId ? owner._id : null,
        ownerName: owner && owner.tenantId === tenantId ? owner.displayName : null,
        notes: license.notes ?? null,
      },
      seats: presented,
      canManage: access.permissions.includes("assets.write"),
    };
  },
});

/** Licenses a person or device holds, for their record pages. */
export const forHolder = query({
  args: {
    userId: v.optional(v.id("users")),
    personId: v.optional(v.id("directoryPeople")),
    assetId: v.optional(v.id("assets")),
  },
  handler: async (ctx, args) => {
    const actor = await requireFeature(ctx, "licenses", "assets.read").catch(() => null);
    if (!actor) return { licenses: [] };
    const tenantId = actor.company._id;
    let seats: Doc<"licenseSeats">[] = [];
    if (args.userId) {
      seats = await ctx.db
        .query("licenseSeats")
        .withIndex("by_company_and_user", (q) => q.eq("tenantId", tenantId).eq("userId", args.userId))
        .take(200);
    } else if (args.personId) {
      seats = await ctx.db
        .query("licenseSeats")
        .withIndex("by_company_and_person", (q) => q.eq("tenantId", tenantId).eq("personId", args.personId))
        .take(200);
    } else if (args.assetId) {
      seats = await ctx.db
        .query("licenseSeats")
        .withIndex("by_company_and_asset", (q) => q.eq("tenantId", tenantId).eq("assetId", args.assetId))
        .take(200);
    }
    const licenses = [];
    for (const seat of seats) {
      const license = await ctx.db.get(seat.licenseId);
      if (license && license.tenantId === tenantId && !license.isArchived) {
        licenses.push({ seatId: seat._id, licenseId: license._id, name: license.name, vendor: license.vendor ?? null });
      }
    }
    return { licenses };
  },
});

const licenseFields = {
  name: v.string(),
  vendor: v.optional(v.string()),
  kind: licenseKind,
  seats: v.optional(v.number()),
  costMinor: v.optional(v.number()),
  currency: v.optional(v.string()),
  billing: v.optional(licenseBilling),
  renewalDay: v.optional(v.string()),
  autoRenews: v.boolean(),
  ownerUserId: v.optional(v.id("users")),
  notes: v.optional(v.string()),
};

type LicenseInput = {
  name: string;
  vendor?: string;
  kind: Doc<"softwareLicenses">["kind"];
  seats?: number;
  costMinor?: number;
  currency?: string;
  billing?: Doc<"softwareLicenses">["billing"];
  renewalDay?: string;
  autoRenews: boolean;
  ownerUserId?: Id<"users">;
  notes?: string;
};

async function cleanLicense(ctx: Reader, tenantId: Id<"tenants">, input: LicenseInput) {
  const name = cleanText(input.name, LICENSE_NAME_MAX);
  if (!name) throw itamError("BAD_REQUEST", "Give the license a name.");
  if (input.seats !== undefined && (!Number.isInteger(input.seats) || input.seats < 0 || input.seats > LICENSE_SEATS_MAX)) {
    throw itamError("BAD_REQUEST", "Seats must be a whole number, or blank for unlimited.");
  }
  if (input.costMinor !== undefined && (!Number.isInteger(input.costMinor) || input.costMinor < 0)) {
    throw itamError("BAD_REQUEST", "Cost must be zero or more.");
  }
  const currency = cleanText(input.currency, 3)?.toUpperCase();
  if (input.costMinor !== undefined && (!currency || !/^[A-Z]{3}$/.test(currency))) {
    throw itamError("BAD_REQUEST", "Choose a currency for the cost.");
  }
  if (input.renewalDay !== undefined && input.renewalDay !== "" && !isDay(input.renewalDay)) {
    throw itamError("BAD_REQUEST", "Renewal date must be a date.");
  }
  if (input.ownerUserId) {
    const owner = await ctx.db.get(input.ownerUserId);
    if (!owner || owner.tenantId !== tenantId) throw itamError("NOT_FOUND", "That owner is not in this company.");
  }
  return {
    name,
    vendor: cleanText(input.vendor, LICENSE_NAME_MAX),
    kind: input.kind,
    seats: input.seats,
    costMinor: input.costMinor,
    currency: input.costMinor !== undefined ? currency : undefined,
    billing: input.billing,
    renewalDay: input.renewalDay || undefined,
    autoRenews: input.autoRenews,
    ownerUserId: input.ownerUserId,
    notes: cleanText(input.notes, NOTES_MAX),
  };
}

export const create = mutation({
  args: licenseFields,
  handler: async (ctx, args) => {
    const access = await requireFeature(ctx, "licenses", "assets.write");
    const tenantId = access.company._id;
    const clean = await cleanLicense(ctx, tenantId, args);
    const now = Date.now();
    const licenseId = await ctx.db.insert("softwareLicenses", {
      tenantId,
      ...clean,
      isArchived: false,
      createdAt: now,
      updatedAt: now,
    });
    await writeAudit(ctx, {
      tenantId,
      actorUserId: access.user._id,
      action: "license.created",
      entityTable: "softwareLicenses",
      entityId: licenseId,
      afterJson: JSON.stringify({ name: clean.name, seats: clean.seats ?? null }),
    });
    return { licenseId };
  },
});

export const update = mutation({
  args: { licenseId: v.id("softwareLicenses"), ...licenseFields },
  handler: async (ctx, args) => {
    const access = await requireFeature(ctx, "licenses", "assets.write");
    const tenantId = access.company._id;
    const license = await loadLicense(ctx, tenantId, args.licenseId);
    const { licenseId, ...input } = args;
    const clean = await cleanLicense(ctx, tenantId, input);
    await ctx.db.patch(license._id, {
      ...clean,
      // A new renewal day gets its own reminder.
      ...(clean.renewalDay !== license.renewalDay ? { remindedForDay: undefined } : {}),
      updatedAt: Date.now(),
    });
    await writeAudit(ctx, {
      tenantId,
      actorUserId: access.user._id,
      action: "license.updated",
      entityTable: "softwareLicenses",
      entityId: licenseId,
      beforeJson: JSON.stringify({ name: license.name, seats: license.seats ?? null, renewalDay: license.renewalDay ?? null }),
      afterJson: JSON.stringify({ name: clean.name, seats: clean.seats ?? null, renewalDay: clean.renewalDay ?? null }),
    });
    return { ok: true };
  },
});

export const setArchived = mutation({
  args: { licenseId: v.id("softwareLicenses"), archived: v.boolean() },
  handler: async (ctx, args) => {
    const access = await requireFeature(ctx, "licenses", "assets.write");
    const tenantId = access.company._id;
    const license = await loadLicense(ctx, tenantId, args.licenseId);
    await ctx.db.patch(license._id, { isArchived: args.archived, updatedAt: Date.now() });
    await writeAudit(ctx, {
      tenantId,
      actorUserId: access.user._id,
      action: args.archived ? "license.archived" : "license.restored",
      entityTable: "softwareLicenses",
      entityId: license._id,
    });
    return { ok: true };
  },
});

export const assignSeat = mutation({
  args: {
    licenseId: v.id("softwareLicenses"),
    userId: v.optional(v.id("users")),
    personId: v.optional(v.id("directoryPeople")),
    assetId: v.optional(v.id("assets")),
    note: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const access = await requireFeature(ctx, "licenses", "assets.write");
    const tenantId = access.company._id;
    const license = await loadLicense(ctx, tenantId, args.licenseId);
    if (license.isArchived) throw itamError("BAD_REQUEST", "Restore the license before assigning seats.");
    const seats = await seatsOf(ctx, license._id);
    if (license.seats !== undefined && seats.length >= license.seats) {
      throw itamError("BAD_REQUEST", "Every seat is taken. Free a seat or raise the seat count first.");
    }
    let holder: { userId?: Id<"users">; personId?: Id<"directoryPeople">; assetId?: Id<"assets">; holderName: string };
    if (args.assetId) {
      if (args.userId || args.personId) throw itamError("BAD_REQUEST", "Assign a seat to a person or a device, not both.");
      const asset = await ctx.db.get(args.assetId);
      if (!asset || asset.tenantId !== tenantId) throw itamError("NOT_FOUND", "That device is not in this company.");
      if (seats.some((seat) => seat.assetId === asset._id)) throw itamError("BAD_REQUEST", "That device already has a seat.");
      holder = { assetId: asset._id, holderName: `${asset.assetTag} · ${asset.name}` };
    } else {
      const resolved = await resolveHolder(ctx, tenantId, { userId: args.userId, personId: args.personId });
      const taken = seats.some(
        (seat) =>
          (resolved.userId && seat.userId === resolved.userId) || (resolved.personId && seat.personId === resolved.personId),
      );
      if (taken) throw itamError("BAD_REQUEST", `${resolved.displayName} already has a seat.`);
      holder = { userId: resolved.userId, personId: resolved.personId, holderName: resolved.displayName };
    }
    const now = Date.now();
    const seatId = await ctx.db.insert("licenseSeats", {
      tenantId,
      licenseId: license._id,
      ...holder,
      note: cleanText(args.note, 200),
      assignedAt: now,
      assignedByUserId: access.user._id,
    });
    await writeAudit(ctx, {
      tenantId,
      actorUserId: access.user._id,
      action: "license.seat_assigned",
      entityTable: "softwareLicenses",
      entityId: license._id,
      afterJson: JSON.stringify({ seatId, holder: holder.holderName }),
    });
    return { seatId };
  },
});

export const releaseSeat = mutation({
  args: { seatId: v.id("licenseSeats") },
  handler: async (ctx, args) => {
    const access = await requireFeature(ctx, "licenses", "assets.write");
    const tenantId = access.company._id;
    const seat = await ctx.db.get(args.seatId);
    if (!seat || seat.tenantId !== tenantId) throw itamError("NOT_FOUND", "Seat was not found.");
    await ctx.db.delete(seat._id);
    await writeAudit(ctx, {
      tenantId,
      actorUserId: access.user._id,
      action: "license.seat_released",
      entityTable: "softwareLicenses",
      entityId: seat.licenseId,
      beforeJson: JSON.stringify({ holder: seat.holderName }),
    });
    return { ok: true };
  },
});

/** Frees every seat a person holds (offboarding). Returns how many were freed. */
export async function releaseSeatsForPerson(
  ctx: MutationCtx,
  tenantId: Id<"tenants">,
  holder: { userId?: Id<"users">; personId?: Id<"directoryPeople"> },
) {
  const rows: Doc<"licenseSeats">[] = [];
  if (holder.userId) {
    rows.push(
      ...(await ctx.db
        .query("licenseSeats")
        .withIndex("by_company_and_user", (q) => q.eq("tenantId", tenantId).eq("userId", holder.userId))
        .take(200)),
    );
  }
  if (holder.personId) {
    for (const seat of await ctx.db
      .query("licenseSeats")
      .withIndex("by_company_and_person", (q) => q.eq("tenantId", tenantId).eq("personId", holder.personId))
      .take(200)) {
      if (!rows.some((row) => row._id === seat._id)) rows.push(seat);
    }
  }
  for (const seat of rows) await ctx.db.delete(seat._id);
  return rows.length;
}

/** Daily: one reminder per renewal, RENEWAL_SOON_DAYS ahead, to people who can edit assets and the owner. */
export const remindRenewals = internalMutation({
  args: {},
  handler: async (ctx) => {
    const day = today();
    const until = new Date(Date.parse(`${day}T00:00:00Z`) + RENEWAL_SOON_DAYS * 86_400_000).toISOString().slice(0, 10);
    const due = await ctx.db
      .query("softwareLicenses")
      .withIndex("by_renewal", (q) => q.eq("isArchived", false).gte("renewalDay", day).lte("renewalDay", until))
      .take(2000);
    const now = Date.now();
    const companyOn = new Map<string, boolean>();
    let reminded = 0;
    for (const license of due) {
      if (!license.renewalDay || license.remindedForDay === license.renewalDay) continue;
      let on = companyOn.get(license.tenantId);
      if (on === undefined) {
        on = hasFeature(await loadModules(ctx, license.tenantId), "licenses");
        companyOn.set(license.tenantId, on);
      }
      if (!on) continue;
      const userIds = await usersWithPermission(ctx, license.tenantId, "assets.write");
      if (license.ownerUserId) userIds.push(license.ownerUserId);
      const days = daysUntil(license.renewalDay, day) ?? 0;
      if (userIds.length > 0) {
        await notifyUsers(ctx, {
          tenantId: license.tenantId,
          userIds,
          severity: "info",
          title: `${license.name} ${license.autoRenews ? "renews" : "expires"} ${days === 0 ? "today" : `in ${days} day${days === 1 ? "" : "s"}`}`,
          body: `${license.name}${license.vendor ? ` (${license.vendor})` : ""} ${license.autoRenews ? "renews" : "ends"} on ${license.renewalDay}. Check the seat count before then.`,
          href: `/licenses/${license._id}`,
          digestKey: `license_renewal:${license._id}:${license.renewalDay}`,
          ruleKey: "license_renewal",
          channels: ["email"],
          now,
        });
      }
      await ctx.db.patch(license._id, { remindedForDay: license.renewalDay });
      reminded += 1;
    }
    return { reminded };
  },
});
