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
const FRESHDESK_TICKET_ID = /^\d{1,20}$/;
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

/** Agent-portal link for a numeric Freshdesk ticket id on a validated domain. */
export function freshdeskAgentTicketUrl(domain: string | null | undefined, freshdeskTicketId: string) {
  const host = domain ? canonicalFreshdeskDomain(domain) : null;
  const id = freshdeskTicketId.trim();
  if (!host || !FRESHDESK_TICKET_ID.test(id)) {
    return null;
  }
  return `https://${host}/a/tickets/${id}`;
}

export type FreshdeskTicketRef =
  | { ok: true; freshdeskTicketId: string }
  | { ok: false; error: string };

const TICKET_PATH = /^\/(?:a|helpdesk|support)\/tickets\/(\d{1,20})(?:\/|$)/;

/**
 * What a technician types into "Link ticket": a ticket number (`1234`, `#1234`)
 * or a ticket link copied from the agent or customer portal. A link must be on
 * the company's Freshdesk domain when one is saved, otherwise any freshdesk.com
 * subdomain. Anything else is rejected with a message that says what to paste.
 */
export function parseFreshdeskTicketRef(input: string, domain: string | null | undefined): FreshdeskTicketRef {
  const raw = input.trim().replace(/^#/, "").trim();
  const host = domain ? canonicalFreshdeskDomain(domain) : null;
  if (!raw) {
    return { ok: false, error: "Enter the Freshdesk ticket number or paste the ticket link." };
  }
  if (FRESHDESK_TICKET_ID.test(raw)) {
    return { ok: true, freshdeskTicketId: raw };
  }
  const looksLikeLink = raw.includes("/") || raw.includes(".");
  if (!looksLikeLink) {
    return { ok: false, error: "A Freshdesk ticket number is digits only, like 1234. You can also paste the ticket link." };
  }
  let url: URL;
  try {
    url = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(raw) ? raw : `https://${raw}`);
  } catch {
    return { ok: false, error: "That link could not be read. Copy the address from the open Freshdesk ticket." };
  }
  const linkHost = url.hostname.toLowerCase();
  const expected = host ? `Paste a link from ${host}.` : "Paste a link from your company's freshdesk.com helpdesk.";
  if ((url.protocol !== "https:" && url.protocol !== "http:") || url.username || url.password || url.port) {
    return { ok: false, error: `That is not a Freshdesk ticket link. ${expected}` };
  }
  if (host ? linkHost !== host : !DOMAIN.test(linkHost)) {
    return { ok: false, error: `That link is on ${linkHost}, not this company's Freshdesk. ${expected}` };
  }
  const match = TICKET_PATH.exec(url.pathname);
  if (!match?.[1]) {
    return {
      ok: false,
      error: "That Freshdesk link does not point at a ticket. Open the ticket and copy its address, or enter the number.",
    };
  }
  return { ok: true, freshdeskTicketId: match[1] };
}

/**
 * Link shown for a stored ticket: the URL Freshdesk sent (when it is on the
 * company domain), otherwise the agent-portal URL built from the ticket id.
 */
export function freshdeskTicketHref(
  stored: string | null | undefined,
  domain: string | null | undefined,
  freshdeskTicketId: string,
) {
  return freshdeskTicketUrl(stored, domain ?? null) ?? freshdeskAgentTicketUrl(domain, freshdeskTicketId);
}

/** Agent-portal "new ticket" page. Freshdesk has no documented URL prefill, so context is copied instead. */
export function freshdeskNewTicketUrl(domain: string | null | undefined) {
  const host = domain ? canonicalFreshdeskDomain(domain) : null;
  return host ? `https://${host}/a/tickets/new` : null;
}

export type FreshdeskAssetContextInput = {
  assetTag: string;
  name: string;
  categoryName?: string | null;
  make?: string | null;
  model?: string | null;
  serials?: string[];
  assigneeName?: string | null;
  locationName?: string | null;
  assetUrl?: string | null;
};

/**
 * Subject and description a technician pastes into a new Freshdesk ticket.
 * The subject starts with the asset tag so webhook/sync tag matching links it.
 */
export function freshdeskAssetContext(input: FreshdeskAssetContextInput) {
  const tag = input.assetTag.trim();
  const subject = `[${tag}] ${input.name.trim()}`.slice(0, 240);
  const makeModel = [input.make, input.model].map((part) => part?.trim()).filter(Boolean).join(" ");
  const serials = (input.serials ?? []).map((serial) => serial.trim()).filter(Boolean);
  const lines: string[] = [`Asset tag: ${tag}`, `Name: ${input.name.trim()}`];
  if (input.categoryName?.trim()) {
    lines.push(`Category: ${input.categoryName.trim()}`);
  }
  if (makeModel) {
    lines.push(`Make and model: ${makeModel}`);
  }
  if (serials.length > 0) {
    lines.push(`Serial: ${serials.join(", ")}`);
  }
  if (input.assigneeName?.trim()) {
    lines.push(`Assigned to: ${input.assigneeName.trim()}`);
  }
  if (input.locationName?.trim()) {
    lines.push(`Location: ${input.locationName.trim()}`);
  }
  if (input.assetUrl?.trim()) {
    lines.push(`Nidus: ${input.assetUrl.trim()}`);
  }
  const description = lines.join("\n");
  return { subject, description, clipboard: `${subject}\n\n${description}` };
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
