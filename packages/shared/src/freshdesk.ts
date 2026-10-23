import { canonicalAssetTag } from "./catalog";
import {
  NONQUALIFYING_TICKET_CLASSIFICATIONS,
  RECURRING_TICKET_CLASSIFICATIONS,
  RELIABILITY_QUALIFYING_THRESHOLD,
  RELIABILITY_RECURRING_THRESHOLD,
  RELIABILITY_WINDOW_MS,
  type TicketClassification,
} from "./model";

/** Sample tickets use these tags. Unknown tags are stored and never become assets. */
export const FRESHDESK_FIXTURE_LINK_TAG = "LAP-100";
export const FRESHDESK_FIXTURE_REVIEW_TAG = "LAP-REVIEW";
export const FRESHDESK_FIXTURE_UNKNOWN_TAG = "GHOST-999";

const NONQUALIFYING = new Set<string>(NONQUALIFYING_TICKET_CLASSIFICATIONS);
const RECURRING = new Set<string>(RECURRING_TICKET_CLASSIFICATIONS);
const DOMAIN =
  /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.freshdesk\.com$/;
const TAG_TOKEN = /[A-Za-z0-9][A-Za-z0-9._/-]{0,39}/g;

export function ticketQualifies(classification: TicketClassification) {
  return !NONQUALIFYING.has(classification);
}

export function ticketCountsAsRecurring(classification: TicketClassification) {
  return RECURRING.has(classification);
}

/**
 * One Freshdesk subdomain, https only. Paths and ports are rejected.
 * `acme.freshdesk.com` is accepted. A pasted https URL is reduced to that host.
 */
export function canonicalFreshdeskDomain(value: string) {
  let candidate = value.trim().toLowerCase();
  if (!candidate || candidate.startsWith("http://")) {
    return null;
  }
  if (candidate.startsWith("https://")) {
    candidate = candidate.slice("https://".length);
  }
  candidate = candidate.split("/")[0]?.split("?")[0]?.split("#")[0] ?? "";
  if (!candidate || candidate.includes("@") || candidate.includes(":")) {
    return null;
  }
  return DOMAIN.test(candidate) ? candidate : null;
}

/**
 * Explicit custom-field values are trusted once they are a canonical tag.
 * Free text must also contain a digit or a separator so ordinary words do not link.
 */
export function extractAssetTags(
  prose: Array<string | null | undefined>,
  explicit: Array<string | null | undefined>,
) {
  const found: string[] = [];
  const seen = new Set<string>();
  const add = (tag: string | null) => {
    if (!tag || seen.has(tag) || found.length >= 10) {
      return;
    }
    seen.add(tag);
    found.push(tag);
  };
  for (const value of explicit) {
    if (!value) {
      continue;
    }
    for (const piece of value.split(/[\s,;]+/)) {
      add(canonicalAssetTag(piece));
    }
  }
  for (const part of prose) {
    if (!part) {
      continue;
    }
    for (const token of part.match(TAG_TOKEN) ?? []) {
      const tag = canonicalAssetTag(token);
      if (!tag || !/[-./_]|\d/.test(tag)) {
        continue;
      }
      add(tag);
    }
  }
  return found;
}

export function freshdeskTicketUrl(value: string | null | undefined, domain: string | null) {
  const raw = value?.trim() ?? "";
  if (!raw.startsWith("https://") || raw.includes("@")) {
    return null;
  }
  const host = raw.slice("https://".length).split("/")[0]?.split("?")[0]?.split("#")[0]?.toLowerCase() ?? "";
  if (!host || host.includes(":") || !host.endsWith(".freshdesk.com")) {
    return null;
  }
  if (domain && host !== domain) {
    return null;
  }
  return raw;
}

export type ReliabilityTicket = {
  classification: TicketClassification;
  openedAt: number;
};

export type ReliabilitySnapshot = {
  windowStart: number;
  windowEnd: number;
  qualifyingTicketCount: number;
  recurringIncidentCount: number;
  recurringClassification: TicketClassification | null;
  reviewRequired: boolean;
};

export type ReliabilityPolicy = {
  windowMs?: number;
  qualifyingThreshold?: number;
  recurringThreshold?: number;
};

/** Confirmed default: five qualifying tickets in the rolling 90-day window. */
export function reliabilitySnapshot(
  tickets: ReliabilityTicket[],
  now: number,
  policy?: ReliabilityPolicy,
): ReliabilitySnapshot {
  const windowEnd = now;
  const windowMs = policy?.windowMs ?? RELIABILITY_WINDOW_MS;
  const qualifyingThreshold = policy?.qualifyingThreshold ?? RELIABILITY_QUALIFYING_THRESHOLD;
  const recurringThreshold = policy?.recurringThreshold ?? RELIABILITY_RECURRING_THRESHOLD;
  const windowStart = now - windowMs;
  const qualifying = tickets.filter(
    (ticket) =>
      ticket.openedAt >= windowStart &&
      ticket.openedAt <= windowEnd &&
      ticketQualifies(ticket.classification),
  );
  const buckets = new Map<TicketClassification, number>();
  for (const ticket of qualifying) {
    if (!ticketCountsAsRecurring(ticket.classification)) {
      continue;
    }
    buckets.set(ticket.classification, (buckets.get(ticket.classification) ?? 0) + 1);
  }
  let recurringIncidentCount = 0;
  let recurringClassification: TicketClassification | null = null;
  for (const [classification, count] of buckets) {
    if (recurringThreshold > 0 && count >= recurringThreshold && count > recurringIncidentCount) {
      recurringIncidentCount = count;
      recurringClassification = classification;
    }
  }
  return {
    windowStart,
    windowEnd,
    qualifyingTicketCount: qualifying.length,
    recurringIncidentCount,
    recurringClassification,
    reviewRequired: qualifying.length >= qualifyingThreshold,
  };
}
