import {
  FRESHDESK_FIXTURE_LINK_TAG,
  FRESHDESK_FIXTURE_REVIEW_TAG,
  FRESHDESK_FIXTURE_UNKNOWN_TAG,
  canonicalFreshdeskDomain,
} from "@itam/shared";

export const FRESHDESK_PAGE_CAP = 3;
export const FRESHDESK_PAGE_SIZE = 100;
export const FRESHDESK_INGEST_CAP = 100;
export const DAY_MS = 24 * 60 * 60 * 1000;

const STATUS_LABELS: Record<string, string> = {
  "2": "Open",
  "3": "Pending",
  "4": "Resolved",
  "5": "Closed",
  "6": "Waiting on Customer",
  "7": "Waiting on Third Party",
};

export type ParsedFreshdeskTicket = {
  freshdeskTicketId: string;
  subject: string;
  status: string;
  openedAt: number | null;
  url: string | null;
  requesterEmail: string | null;
  description: string | null;
  explicitTags: string[];
};

export type IngestChannel = "webhook_new" | "sync" | "sample" | "manual" | "sidebar";

function asRecord(value: unknown) {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return null;
  }
  return value as Record<string, unknown>;
}

function text(value: unknown) {
  if (typeof value === "number" && Number.isFinite(value)) {
    return String(value);
  }
  return typeof value === "string" ? value : undefined;
}

function clip(value: string, max: number) {
  const trimmed = value.trim();
  return trimmed.length > max ? trimmed.slice(0, max) : trimmed;
}

function statusLabel(value: unknown) {
  const raw = text(value)?.trim() ?? "";
  if (!raw) {
    return "Open";
  }
  return clip(STATUS_LABELS[raw] ?? raw, 40);
}

function openedAtFrom(value: unknown) {
  const raw = text(value);
  if (!raw) {
    return null;
  }
  const parsed = Date.parse(raw);
  return Number.isFinite(parsed) ? parsed : null;
}

function explicitTags(record: Record<string, unknown>, assetTagField: string | null) {
  const tags: Array<string | null | undefined> = [];
  const custom = asRecord(record.custom_fields) ?? asRecord(record.customFields);
  if (custom) {
    if (assetTagField && typeof custom[assetTagField] === "string") {
      tags.push(custom[assetTagField]);
    }
    tags.push(text(custom.cf_asset_tag), text(custom.asset_tag), text(custom.cf_itam_asset_tag));
  }
  if (assetTagField) {
    // Freshdesk's "simple" webhook content names a custom field ticket_<key>.
    tags.push(text(record[assetTagField]), text(record[`ticket_${assetTagField}`]));
  }
  tags.push(
    text(record.asset_tag),
    text(record.cf_asset_tag),
    text(record.ticket_cf_asset_tag),
    text(record.ticket_asset_tag),
  );
  return tags.filter((tag): tag is string => Boolean(tag && tag.trim()));
}

function unwrapTicket(body: unknown) {
  const record = asRecord(body);
  if (!record) {
    return null;
  }
  return asRecord(record.freshdesk_webhook) ?? asRecord(record.ticket) ?? record;
}

export function parseFreshdeskTicket(
  body: unknown,
  assetTagField: string | null,
): ParsedFreshdeskTicket | null {
  const record = unwrapTicket(body);
  if (!record) {
    return null;
  }
  const id = text(record.id) ?? text(record.ticket_id);
  if (!id?.trim() || /\s/.test(id.trim()) || id.trim().length > 64) {
    return null;
  }
  const freshdeskTicketId = id.trim();
  const subject = clip(
    text(record.subject) ?? text(record.ticket_subject) ?? `Freshdesk ticket ${freshdeskTicketId}`,
    240,
  );
  const description =
    text(record.description_text) ?? text(record.description) ?? text(record.ticket_description) ?? null;
  const requester = asRecord(record.requester);
  const email =
    text(requester?.email) ??
    text(record.requester_email) ??
    text(record.ticket_requester_email) ??
    text(record.email);
  return {
    freshdeskTicketId,
    subject,
    status: statusLabel(record.status ?? record.ticket_status),
    openedAt: openedAtFrom(record.created_at ?? record.ticket_created_at ?? record.createdAt),
    url: text(record.url) ?? text(record.ticket_url) ?? null,
    requesterEmail: email && email.includes("@") ? clip(email, 200) : null,
    description: description ? clip(description, 4000) : null,
    explicitTags: explicitTags(record, assetTagField),
  };
}

export function parseFreshdeskTicketList(body: unknown, assetTagField: string | null) {
  const record = asRecord(body);
  const rows = Array.isArray(body) ? body : Array.isArray(record?.tickets) ? record.tickets : [];
  const tickets: ParsedFreshdeskTicket[] = [];
  for (const row of rows) {
    const ticket = parseFreshdeskTicket(row, assetTagField);
    if (ticket) {
      tickets.push(ticket);
    }
  }
  return tickets;
}

export function freshdeskFixtures(now: number): ParsedFreshdeskTicket[] {
  const review = [1, 2, 3, 4, 5].map((day) => ({
    freshdeskTicketId: `fixture-review-${day}`,
    subject: `Hardware fault on ${FRESHDESK_FIXTURE_REVIEW_TAG} (${day})`,
    status: "Open",
    openedAt: now - day * DAY_MS,
    url: `https://preview.freshdesk.com/helpdesk/tickets/${2000 + day}`,
    requesterEmail: "tech@example.com",
    description: `Asset tag ${FRESHDESK_FIXTURE_REVIEW_TAG} failed again.`,
    explicitTags: [FRESHDESK_FIXTURE_REVIEW_TAG],
  }));
  return [
    {
      freshdeskTicketId: "fixture-lap-100",
      subject: `Display flicker ${FRESHDESK_FIXTURE_LINK_TAG}`,
      status: "Open",
      openedAt: now - DAY_MS,
      url: "https://preview.freshdesk.com/helpdesk/tickets/1001",
      requesterEmail: "ada@example.com",
      description: `Please check asset tag ${FRESHDESK_FIXTURE_LINK_TAG}.`,
      explicitTags: [],
    },
    ...review,
    {
      freshdeskTicketId: "fixture-review-old",
      subject: `Old incident ${FRESHDESK_FIXTURE_REVIEW_TAG}`,
      status: "Closed",
      openedAt: now - 120 * DAY_MS,
      url: "https://preview.freshdesk.com/helpdesk/tickets/1990",
      requesterEmail: "ada@example.com",
      description: `Historical note for ${FRESHDESK_FIXTURE_REVIEW_TAG}.`,
      explicitTags: [FRESHDESK_FIXTURE_REVIEW_TAG],
    },
    {
      freshdeskTicketId: "fixture-ghost",
      subject: `Unknown device ${FRESHDESK_FIXTURE_UNKNOWN_TAG}`,
      status: "Open",
      openedAt: now - 2 * DAY_MS,
      url: "https://preview.freshdesk.com/helpdesk/tickets/9001",
      requesterEmail: null,
      description: `Tag ${FRESHDESK_FIXTURE_UNKNOWN_TAG} is not in the catalog.`,
      explicitTags: [FRESHDESK_FIXTURE_UNKNOWN_TAG],
    },
    {
      freshdeskTicketId: "fixture-notag",
      subject: "Password reset request",
      status: "Open",
      openedAt: now - 2 * DAY_MS,
      url: null,
      requesterEmail: "pat@example.com",
      description: "No device mentioned.",
      explicitTags: [],
    },
  ];
}

export function fixtureDomain() {
  return canonicalFreshdeskDomain("preview.freshdesk.com");
}
