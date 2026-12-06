/**
 * Driving distance for a trip on the web (#103), from the Apple Maps Server
 * API. The phone app works it out on the device with MapKit instead.
 *
 * Only the place text goes to Apple: a company location's address (else its
 * name), or what the person typed. Nothing is stored; the form fills its
 * distance fields and the person saves the trip as usual.
 */
import { convertDistance, roundDistance, TRIP_STOPS_MAX, type DistanceUnit } from "@itam/shared";
import { v } from "convex/values";
import { internal } from "./_generated/api";
import { action, internalMutation, internalQuery } from "./_generated/server";
import { appleMapsConfig, AppleMapsError, drivingLegsMeters } from "./lib/appleMaps";
import { itamError } from "./lib/errors";
import { requireFeature } from "./lib/features";
import { consumeRateLimits, pruneRateLimitBuckets, type RateLimit } from "./lib/rateLimit";

const PLACE_MAX = 300;
const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;

/**
 * Apple calls (one per leg) allowed. Apple's free quota is per developer
 * account per day, so the deployment-wide cap keeps one busy company, or a
 * leaked session, from using it all up.
 */
export const ROUTE_LIMITS = { userPerHour: 60, companyPerDay: 1_500, allPerDay: 20_000 } as const;

function routeLimits(userId: string, tenantId: string): RateLimit[] {
  return [
    {
      key: `maps:user:${userId}`,
      windowMs: HOUR,
      max: ROUTE_LIMITS.userPerHour,
      message: "You have worked out a lot of routes this hour. Enter the distance, or try again later.",
    },
    {
      key: `maps:company:${tenantId}`,
      windowMs: DAY,
      max: ROUTE_LIMITS.companyPerDay,
      message: "Your company has reached today's driving distance limit. Enter the distance instead.",
    },
    {
      key: "maps:all",
      windowMs: DAY,
      max: ROUTE_LIMITS.allPerDay,
      message: "Driving distance is busy today. Enter the distance instead.",
    },
  ];
}

const placeArg = v.object({ locationId: v.optional(v.id("locations")), text: v.optional(v.string()) });

/** Checks the caller may log trips and turns each place into text Apple Maps can look up. */
export const routePlan = internalQuery({
  args: { places: v.array(placeArg) },
  handler: async (ctx, args) => {
    const access = await requireFeature(ctx, "mileage");
    if (args.places.length < 2 || args.places.length > TRIP_STOPS_MAX + 2) {
      throw itamError("BAD_REQUEST", "Pick a start, an end, and at most 10 stops.");
    }
    const queries: string[] = [];
    for (const place of args.places) {
      if (place.locationId) {
        const location = await ctx.db.get(place.locationId);
        if (!location || location.tenantId !== access.company._id || location.isArchived) {
          throw itamError("NOT_FOUND", "One of the places is not a location in this company.");
        }
        queries.push(location.address?.trim() || location.name);
        continue;
      }
      const text = place.text?.trim().replace(/\s+/g, " ") ?? "";
      if (!text) {
        throw itamError("BAD_REQUEST", "Fill in every place first.");
      }
      if (text.length > PLACE_MAX) {
        throw itamError("BAD_REQUEST", `A place must be ${PLACE_MAX} characters or fewer.`);
      }
      queries.push(text);
    }
    return { unit: access.modules.distanceUnit, queries, userId: access.user._id, tenantId: access.company._id };
  },
});

/** Counts this request's Apple calls against the limits, or refuses it without counting. */
export const spendRouteBudget = internalMutation({
  args: { userId: v.id("users"), tenantId: v.id("tenants"), calls: v.number() },
  handler: async (ctx, args) => {
    return await consumeRateLimits(ctx, routeLimits(args.userId, args.tenantId), args.calls);
  },
});

/** Daily: drops counters from windows that ended over a day ago. */
export const pruneRateLimits = internalMutation({
  args: {},
  handler: async (ctx) => {
    let removed = 0;
    let page = 0;
    do {
      page = await pruneRateLimitBuckets(ctx, Date.now() - 2 * DAY);
      removed += page;
    } while (page === 500 && removed < 4_000);
    return { removed };
  },
});

export type DrivingDistanceResult =
  | { ok: true; unit: DistanceUnit; legs: number[] }
  | { ok: false; reason: "not_configured" | "not_found" | "no_route" | "unavailable" | "rate_limited"; message: string; retryAt?: number };

/** Driving distance of each leg, in the company's unit to 0.1. */
export const drivingDistance = action({
  args: { places: v.array(placeArg) },
  handler: async (ctx, args): Promise<DrivingDistanceResult> => {
    const plan = await ctx.runQuery(internal.mileageRoute.routePlan, { places: args.places });
    const config = appleMapsConfig();
    if (!config) {
      return { ok: false, reason: "not_configured", message: "Driving distance is not set up on this Nidus server." };
    }
    const budget = await ctx.runMutation(internal.mileageRoute.spendRouteBudget, {
      userId: plan.userId,
      tenantId: plan.tenantId,
      calls: plan.queries.length - 1,
    });
    if (!budget.ok) {
      return { ok: false, reason: "rate_limited", message: budget.message, retryAt: budget.retryAt };
    }
    try {
      const meters = await drivingLegsMeters(config, plan.queries);
      const legs = meters.map((value) => roundDistance(convertDistance(value / 1000, "km", plan.unit)));
      return { ok: true, unit: plan.unit, legs };
    } catch (error) {
      if (error instanceof AppleMapsError) {
        if (error.kind === "auth") {
          console.error("apple_maps_auth_failed");
          return { ok: false, reason: "unavailable", message: "Apple Maps is not available right now. Enter the distance instead." };
        }
        return { ok: false, reason: error.kind, message: `${error.message} Enter the distance instead.` };
      }
      console.error("apple_maps_failed", error instanceof Error ? error.message : "unknown");
      return { ok: false, reason: "unavailable", message: "Apple Maps is not available right now. Enter the distance instead." };
    }
  },
});
