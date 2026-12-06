/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { afterEach, describe, expect, test, vi } from "vitest";
import {
  extractAssetTags,
  freshdeskAgentTicketUrl,
  freshdeskAssetContext,
  freshdeskTicketHref,
  parseFreshdeskTicketRef,
} from "@itam/shared";
import { api, internal } from "./_generated/api";
import { tokenMatches } from "./lib/freshdeskAuth";
import { checkFreshdeskConnection, fetchFreshdeskTicket, fetchFreshdeskTickets } from "./lib/freshdeskFetch";
import { DAY_MS, parseFreshdeskTicket, parseFreshdeskTicketList } from "./lib/freshdeskModel";
import schema from "./schema";

const modules = import.meta.glob([
  "./**/*.ts",
  "!./**/*.test.ts",
  "!./auth.ts",
  "!./auth.config.ts",
  "!./convex.config.ts",
  "!./http.ts",
  "!./entra.ts",
]);

const TENANT_A = "11111111-1111-4111-8111-111111111111";
const TENANT_B = "22222222-2222-4222-8222-222222222222";
const CLIENT_B = "33333333-3333-4333-8333-333333333333";
const ADMIN_GROUP = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const TECH_GROUP = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const VIEWER_GROUP = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
const INVENTORY_GROUP = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";
const ADMIN_OID = "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee";
const TECH_OID = "ffffffff-ffff-4fff-8fff-ffffffffffff";
const VIEWER_OID = "12121212-1212-4212-8212-121212121212";
const INVENTORY_OID = "34343434-3434-4343-8343-343434343434";
const OTHER_OID = "56565656-5656-4565-8565-565656565656";
const API_KEY = "freshdesk-api-key-value";
const WEBHOOK_SECRET = "freshdesk-webhook-secret";

async function boot() {
  process.env.MICROSOFT_TENANT_ID = TENANT_A;
  process.env.ITAM_BOOTSTRAP_ADMIN_GROUP_ID = ADMIN_GROUP;
  process.env.ITAM_SIGNUP_ENABLED = "true";
  delete process.env.ITAM_FRESHDESK_DRY_RUN;
  delete process.env.ITAM_LOCAL_DEV_BYPASS;
  delete process.env.SITE_URL;
  delete process.env.FRESHDESK_DOMAIN;
  delete process.env.FRESHDESK_API_KEY;
  delete process.env.FRESHDESK_WEBHOOK_SECRET;
  delete process.env.FRESHDESK_COMPANY_SLUG;
  const t = convexTest(schema, modules);
  await t.mutation(api.authz.ensureSystemRoles, {});
  await t.mutation(internal.authz.applyDirectorySync, {
    betterAuthUserId: "ba-admin",
    entraObjectId: ADMIN_OID,
    entraTenantId: TENANT_A,
    displayName: "Ada Admin",
    groupIds: [ADMIN_GROUP],
    source: "graph",
  });
  await t.mutation(internal.tenants.provision, {
    name: "Northwind",
    slug: "northwind",
    entraDirectoryId: TENANT_B,
    clientId: CLIENT_B,
    clientSecret: "northwind-secret",
  });
  await t.mutation(internal.authz.applyDirectorySync, {
    betterAuthUserId: "ba-other",
    entraObjectId: OTHER_OID,
    entraTenantId: TENANT_B,
    displayName: "Bea North",
    groupIds: [],
    source: "graph",
  });
  return {
    t,
    admin: t.withIdentity({ subject: "ba-admin" }),
    other: t.withIdentity({ subject: "ba-other" }),
  };
}

async function syncRole(
  t: Awaited<ReturnType<typeof boot>>["t"],
  args: { betterAuthUserId: string; entraObjectId: string; groupIds: string[]; displayName: string },
) {
  await t.mutation(internal.authz.applyDirectorySync, {
    ...args,
    entraTenantId: TENANT_A,
    source: "graph",
  });
  return t.withIdentity({ subject: args.betterAuthUserId });
}

async function companyId(admin: Awaited<ReturnType<typeof boot>>["admin"]) {
  const access = await admin.query(api.authz.getMyAccess, {});
  if (!access.company?.id) {
    throw new Error("missing company");
  }
  return access.company.id;
}

async function makeAsset(
  client: Awaited<ReturnType<typeof boot>>["admin"],
  assetTag: string,
  name: string,
) {
  const category = await client.mutation(api.categories.create, { name, kind: "asset" });
  const created = await client.mutation(api.assets.create, {
    assetTag,
    categoryId: category.categoryId,
    name,
    condition: "good",
    status: "in_stock",
    serials: [],
    customFields: [],
  });
  return created.assetId;
}

function ticket(id: string, tag: string, openedAt: number) {
  return {
    freshdeskTicketId: id,
    subject: `Fault on ${tag}`,
    status: "Open",
    openedAt,
    url: "https://acme.freshdesk.com/helpdesk/tickets/1",
    requesterEmail: "ada@example.com",
    description: `Asset tag ${tag} failed.`,
    explicitTags: [tag],
  };
}

describe("freshdesk parsers", () => {
  test("builds safe Freshdesk links and tag-first ticket context", () => {
    expect(freshdeskAgentTicketUrl("acme.freshdesk.com", "42")).toBe("https://acme.freshdesk.com/a/tickets/42");
    expect(freshdeskAgentTicketUrl("acme.freshdesk.com", "manual-1")).toBeNull();
    expect(freshdeskAgentTicketUrl("evil.example", "42")).toBeNull();
    expect(freshdeskTicketHref("https://other.freshdesk.com/helpdesk/tickets/9", "acme.freshdesk.com", "9")).toBe(
      "https://acme.freshdesk.com/a/tickets/9",
    );
    expect(freshdeskTicketHref(null, null, "9")).toBeNull();
    const context = freshdeskAssetContext({
      assetTag: "LAP-100",
      name: "Desk laptop",
      make: "Dell",
      model: "Latitude 7440",
      serials: ["SN1", " "],
      assigneeName: "Ada Admin",
    });
    expect(context.subject).toBe("[LAP-100] Desk laptop");
    expect(context.description).toContain("Make and model: Dell Latitude 7440");
    expect(context.description).toContain("Serial: SN1\n");
    expect(context.description).not.toContain("Location:");
    expect(extractAssetTags([context.subject], [])).toContain("LAP-100");
  });

  test("reads a new-ticket webhook and a list without treating plain words as tags", () => {
    const webhook = parseFreshdeskTicket(
      {
        freshdesk_webhook: {
          ticket_id: "42",
          ticket_subject: "Laptop will not boot",
          ticket_description: "Please see LAP-100 in the lab.",
          ticket_status: "Open",
          ticket_url: "https://acme.freshdesk.com/helpdesk/tickets/42",
          ticket_cf_asset_tag: "LAP-100",
        },
      },
      "cf_asset_tag",
    );
    expect(webhook?.freshdeskTicketId).toBe("42");
    expect(webhook?.explicitTags).toContain("LAP-100");
    expect(webhook?.url).toContain("acme.freshdesk.com");

    const list = parseFreshdeskTicketList(
      [{ id: 7, subject: "Password reset", description_text: "No device", status: 2, created_at: "2026-10-01T00:00:00Z" }],
      null,
    );
    expect(list[0]?.freshdeskTicketId).toBe("7");
    expect(list[0]?.status).toBe("Open");
    expect(list[0]?.explicitTags).toEqual([]);
  });

  test("ticket list errors omit the API key and stay on the company host", async () => {
    const secret = "super-secret-freshdesk-key";
    const urls: string[] = [];
    const fetchImpl: typeof fetch = async (input) => {
      urls.push(String(input));
      return new Response(JSON.stringify({ error: secret }), { status: 401 });
    };
    await expect(
      fetchFreshdeskTickets(
        {
          domain: "acme.freshdesk.com",
          apiKey: secret,
          ingestSince: Date.now(),
          assetTagField: null,
        },
        fetchImpl,
      ),
    ).rejects.toThrow(/Freshdesk ticket list failed \(401\)/);
    expect(urls[0]).toContain("https://acme.freshdesk.com/api/v2/tickets");
    expect(urls[0]).not.toContain(secret);
  });

  test("webhook tokens match by digest", async () => {
    expect(await tokenMatches("freshdesk-webhook-secret", "freshdesk-webhook-secret")).toBe(true);
    expect(await tokenMatches("other-webhook-secret", "freshdesk-webhook-secret")).toBe(false);
    expect(await tokenMatches("", "freshdesk-webhook-secret")).toBe(false);
  });
});

describe("freshdesk linking and reliability", () => {
  test("links a new ticket by tag, stores an unknown tag, and does not create an asset", async () => {
    const { t, admin } = await boot();
    const tenantId = await companyId(admin);
    const assetId = await makeAsset(admin, "LAP-100", "Loaner laptop");
    const now = Date.now();
    const stats = await t.mutation(internal.support.applyIncoming, {
      tenantId,
      channel: "webhook_new",
      now,
      ingestSince: now - 7 * DAY_MS,
      domain: "acme.freshdesk.com",
      tickets: [
        ticket("fd-100", "LAP-100", now - DAY_MS),
        ticket("fd-ghost", "GHOST-999", now - DAY_MS),
        {
          freshdeskTicketId: "fd-plain",
          subject: "Password reset request",
          status: "Open",
          openedAt: now - DAY_MS,
          url: null,
          requesterEmail: null,
          description: "No device mentioned",
          explicitTags: [],
        },
      ],
    });
    expect(stats.assetsCreated).toBe(0);
    expect(stats.inserted).toBe(3);
    expect(stats.linked).toBe(1);
    expect(stats.reviewsOpened).toBe(0);
    expect((await admin.query(api.assets.list, {})).assets).toHaveLength(1);
    const overview = await admin.query(api.support.overview, {});
    const linked = overview.tickets.find((row) => row.external.freshdeskTicketId === "fd-100");
    expect(linked?.itam.links.map((link) => link.assetTag)).toEqual(["LAP-100"]);
    expect(linked?.itam.links[0]?.linkSource).toBe("asset_tag");
    expect(linked?.external.subject).toBe("Fault on LAP-100");
    const ghost = overview.tickets.find((row) => row.external.freshdeskTicketId === "fd-ghost");
    expect(ghost?.itam.links).toEqual([]);
    expect(ghost?.itam.assetTagsSeen).toContain("GHOST-999");
    const asset = await admin.query(api.assets.get, { assetId });
    expect(asset.status).toBe("in_stock");
    expect(asset.isArchived).toBe(false);
    const sidebar = await t.query(internal.support.sidebarRead, { tenantId, assetTag: "LAP-100" });
    expect(sidebar.found).toBe(true);
    if (sidebar.found) {
      expect(sidebar.asset.assetTag).toBe("LAP-100");
      expect(sidebar.supportHistory.map((row) => row.freshdeskTicketId)).toContain("fd-100");
    }
    const missing = await t.query(internal.support.sidebarRead, { tenantId, assetTag: "GHOST-999" });
    expect(missing.found).toBe(false);
    expect((await admin.query(api.assets.list, {})).assets).toHaveLength(1);

    const again = await t.mutation(internal.support.applyIncoming, {
      tenantId,
      channel: "webhook_new",
      now,
      ingestSince: now - 7 * DAY_MS,
      domain: "acme.freshdesk.com",
      tickets: [
        {
          ...ticket("fd-100", "LAP-100", now - DAY_MS),
          subject: "Rewritten subject",
        },
      ],
    });
    expect(again.inserted).toBe(0);
    expect(again.skippedExisting).toBe(1);
    expect(again.linked).toBe(0);
    const reread = await admin.query(api.support.getTicket, { ticketId: linked!.id });
    expect(reread.external.subject).toBe("Fault on LAP-100");
  });

  test("hides another company's tickets and reviews", async () => {
    const { t, admin, other } = await boot();
    const tenantId = await companyId(admin);
    const otherTenant = await companyId(other);
    await makeAsset(admin, "LAP-REVIEW", "Ada review laptop");
    await makeAsset(other, "LAP-REVIEW", "Bea review laptop");
    const now = Date.now();
    await t.mutation(internal.support.applyIncoming, {
      tenantId,
      channel: "sample",
      now,
      ingestSince: null,
      domain: null,
      tickets: [1, 2, 3, 4, 5].map((day) => ticket(`cross-${day}`, "LAP-REVIEW", now - day * DAY_MS)),
    });
    const mine = await admin.query(api.support.overview, {});
    const ticketId = mine.tickets[0]?.id;
    const reviewId = mine.reviews[0]?.id;
    if (!ticketId || !reviewId) {
      throw new Error("missing support rows");
    }
    expect((await other.query(api.support.overview, {})).tickets).toEqual([]);
    expect((await other.query(api.support.overview, {})).reviews).toEqual([]);
    await expect(other.query(api.support.getTicket, { ticketId })).rejects.toThrow(/not found/i);
    await expect(other.query(api.support.getReview, { reviewId })).rejects.toThrow(/not found/i);
    await expect(other.query(api.support.forAsset, { assetId: mine.reviews[0]!.assetId })).rejects.toThrow(/not found/i);
    const otherAsset = (await other.query(api.assets.list, {})).assets[0];
    expect(otherAsset?.assetTag).toBe("LAP-REVIEW");
    expect((await other.query(api.support.forAsset, { assetId: otherAsset!.id })).tickets).toEqual([]);
    expect((await admin.query(api.assets.list, {})).assets).toHaveLength(1);
    expect((await other.query(api.assets.list, {})).assets).toHaveLength(1);
    expect(tenantId).not.toBe(otherTenant);
  });

  test("opens a review at five tickets in 90 days and leaves the asset in stock", async () => {
    const { t, admin } = await boot();
    const tenantId = await companyId(admin);
    const assetId = await makeAsset(admin, "LAP-REVIEW", "Review laptop");
    const now = Date.now();
    const firstFour = await t.mutation(internal.support.applyIncoming, {
      tenantId,
      channel: "webhook_new",
      now,
      ingestSince: now - 200 * DAY_MS,
      domain: "acme.freshdesk.com",
      tickets: [1, 2, 3, 4].map((day) => ticket(`win-${day}`, "LAP-REVIEW", now - day * DAY_MS)),
    });
    expect(firstFour.reviewsOpened).toBe(0);
    expect((await admin.query(api.support.overview, {})).reviews).toEqual([]);

    const fifth = await t.mutation(internal.support.applyIncoming, {
      tenantId,
      channel: "webhook_new",
      now,
      ingestSince: now - 200 * DAY_MS,
      domain: "acme.freshdesk.com",
      tickets: [
        ticket("win-5", "LAP-REVIEW", now - 5 * DAY_MS),
        ticket("win-old", "LAP-REVIEW", now - 120 * DAY_MS),
      ],
    });
    expect(fifth.assetsCreated).toBe(0);
    expect(fifth.reviewsOpened).toBe(1);
    expect(fifth.skippedBeforeWatermark).toBe(0);
    const overview = await admin.query(api.support.overview, {});
    expect(overview.reviews).toHaveLength(1);
    expect(overview.reviews[0]?.status).toBe("open");
    expect(overview.reviews[0]?.qualifyingTicketCount).toBe(5);
    const asset = await admin.query(api.assets.get, { assetId });
    expect(asset.status).toBe("in_stock");
    expect(asset.isArchived).toBe(false);
    const support = await admin.query(api.support.forAsset, { assetId });
    expect(support.live.qualifyingTicketCount).toBe(5);
    expect(support.assetStatus).toBe("in_stock");
    expect(support.assetArchived).toBe(false);

    const reviewId = overview.reviews[0]!.id;
    await admin.mutation(api.support.dismissReview, { reviewId });
    const afterDismiss = await admin.query(api.assets.get, { assetId });
    expect(afterDismiss.status).toBe("in_stock");
    expect(afterDismiss.isArchived).toBe(false);
    expect((await admin.query(api.support.getReview, { reviewId })).status).toBe("dismissed");

    const recommendedAsset = await makeAsset(admin, "LAP-200", "Second laptop");
    await t.mutation(internal.support.applyIncoming, {
      tenantId,
      channel: "sample",
      now,
      ingestSince: null,
      domain: null,
      tickets: [1, 2, 3, 4, 5].map((day) => ticket(`rec-${day}`, "LAP-200", now - day * DAY_MS)),
    });
    const second = (await admin.query(api.support.overview, {})).reviews.find((review) => review.assetTag === "LAP-200");
    if (!second) {
      throw new Error("missing second review");
    }
    await admin.mutation(api.support.recommendReplacement, { reviewId: second.id });
    const still = await admin.query(api.assets.get, { assetId: recommendedAsset });
    expect(still.status).toBe("in_stock");
    expect(still.isArchived).toBe(false);
    expect((await admin.query(api.support.getReview, { reviewId: second.id })).status).toBe("replacement_recommended");
  });

  test("skips tickets created before the connector watermark", async () => {
    const { t, admin } = await boot();
    const tenantId = await companyId(admin);
    await admin.mutation(api.support.updateSettings, {
      enabled: true,
      domain: "acme.freshdesk.com",
      apiKey: API_KEY,
      webhookSecret: WEBHOOK_SECRET,
    });
    const settings = await admin.query(api.support.getSettings, {});
    expect(settings.ingestSince).not.toBeNull();
    const stats = await t.mutation(internal.support.applyIncoming, {
      tenantId,
      channel: "sync",
      now: Date.now(),
      ingestSince: settings.ingestSince,
      domain: "acme.freshdesk.com",
      tickets: [ticket("old-sync", "LAP-100", Date.now() - 30 * DAY_MS)],
    });
    expect(stats.inserted).toBe(0);
    expect(stats.skippedBeforeWatermark).toBe(1);
    expect(stats.assetsCreated).toBe(0);
    expect((await admin.query(api.support.overview, {})).tickets).toEqual([]);
  });

  test("provisional recurring signal does not open a review by itself", async () => {
    const { t, admin } = await boot();
    const tenantId = await companyId(admin);
    await makeAsset(admin, "LAP-300", "Repeat laptop");
    const now = Date.now();
    await t.mutation(internal.support.applyIncoming, {
      tenantId,
      channel: "sample",
      now,
      ingestSince: null,
      domain: null,
      tickets: [1, 2, 3].map((day) => ticket(`sub-${day}`, "LAP-300", now - day * DAY_MS)),
    });
    const before = await admin.query(api.support.overview, {});
    expect(before.reviews.filter((review) => review.assetTag === "LAP-300")).toEqual([]);
    for (const row of before.tickets.filter((item) => item.external.freshdeskTicketId.startsWith("sub-"))) {
      await admin.mutation(api.support.classify, { ticketId: row.id, classification: "hardware" });
    }
    const after = await admin.query(api.support.overview, {});
    expect(after.reviews.filter((review) => review.assetTag === "LAP-300")).toEqual([]);
    expect(after.recurringSignals.map((signal) => signal.assetTag)).toContain("LAP-300");
    expect(after.recurringSignals.find((signal) => signal.assetTag === "LAP-300")?.provisional).toBe(true);
    const asset = (await admin.query(api.assets.list, {})).assets.find((row) => row.assetTag === "LAP-300");
    expect(asset?.status).toBe("in_stock");
  });

  test("manual link requires an existing asset and support.write", async () => {
    const { t, admin } = await boot();
    await admin.mutation(api.authz.upsertGroupMapping, { entraGroupObjectId: TECH_GROUP, roleKey: "tech" });
    await admin.mutation(api.authz.upsertGroupMapping, { entraGroupObjectId: VIEWER_GROUP, roleKey: "viewer" });
    await admin.mutation(api.authz.upsertGroupMapping, { entraGroupObjectId: INVENTORY_GROUP, roleKey: "inventory" });
    const tech = await syncRole(t, {
      betterAuthUserId: "ba-tech",
      entraObjectId: TECH_OID,
      groupIds: [TECH_GROUP],
      displayName: "Tech",
    });
    const viewer = await syncRole(t, {
      betterAuthUserId: "ba-viewer",
      entraObjectId: VIEWER_OID,
      groupIds: [VIEWER_GROUP],
      displayName: "Viewer",
    });
    const inventory = await syncRole(t, {
      betterAuthUserId: "ba-inventory",
      entraObjectId: INVENTORY_OID,
      groupIds: [INVENTORY_GROUP],
      displayName: "Inventory",
    });
    await makeAsset(admin, "LAP-100", "Desk laptop");
    await expect(
      admin.action(api.support.linkManual, {
        freshdeskTicketId: "1001",
        subject: "Broken hinge",
        assetTag: "GHOST-999",
      }),
    ).rejects.toThrow(/no asset uses that tag/i);
    expect((await admin.query(api.assets.list, {})).assets).toHaveLength(1);
    const linked = await tech.action(api.support.linkManual, {
      freshdeskTicketId: "1001",
      subject: "Broken hinge",
      assetTag: "lap 100",
    });
    expect(linked.linked).toBe(true);
    expect(linked.assetsCreated).toBe(0);
    const ticketRow = (await viewer.query(api.support.overview, {})).tickets.find(
      (row) => row.external.freshdeskTicketId === "1001",
    );
    expect(ticketRow?.itam.origin).toBe("manual");
    expect(ticketRow?.itam.links[0]?.linkSource).toBe("manual");
    await expect(viewer.mutation(api.support.classify, { ticketId: ticketRow!.id, classification: "hardware" })).rejects.toThrow(
      /Missing permission/,
    );
    await expect(inventory.query(api.support.overview, {})).rejects.toThrow(/Missing permission/);
    await expect(
      tech.mutation(api.support.updateSettings, {
        enabled: true,
        domain: "acme.freshdesk.com",
        apiKey: API_KEY,
        webhookSecret: WEBHOOK_SECRET,
      }),
    ).rejects.toThrow(/Missing permission/);
    await tech.mutation(api.support.classify, { ticketId: ticketRow!.id, classification: "hardware" });
    expect((await admin.query(api.support.getTicket, { ticketId: ticketRow!.id })).itam.classification).toBe("hardware");
  });

  test("asset support tab exposes ticket links and actions only while Freshdesk is connected", async () => {
    const { t, admin } = await boot();
    await admin.mutation(api.authz.upsertGroupMapping, { entraGroupObjectId: VIEWER_GROUP, roleKey: "viewer" });
    await admin.mutation(api.authz.upsertGroupMapping, { entraGroupObjectId: INVENTORY_GROUP, roleKey: "inventory" });
    const viewer = await syncRole(t, {
      betterAuthUserId: "ba-viewer",
      entraObjectId: VIEWER_OID,
      groupIds: [VIEWER_GROUP],
      displayName: "Viewer",
    });
    const inventory = await syncRole(t, {
      betterAuthUserId: "ba-inventory",
      entraObjectId: INVENTORY_OID,
      groupIds: [INVENTORY_GROUP],
      displayName: "Inventory",
    });
    const assetId = await makeAsset(admin, "LAP-100", "Desk laptop");
    await admin.action(api.support.linkManual, { freshdeskTicketId: "4321", subject: "[LAP-100] Hinge", assetTag: "LAP-100" });

    const disconnected = await admin.query(api.support.forAsset, { assetId });
    expect(disconnected.connector).toEqual({ connected: false, domain: null, newTicketUrl: null });
    expect(disconnected.tickets[0]?.href).toBeNull();

    await admin.mutation(api.support.updateSettings, {
      enabled: true,
      domain: "acme.freshdesk.com",
      apiKey: API_KEY,
      webhookSecret: WEBHOOK_SECRET,
    });
    const tenantId = await companyId(admin);
    await t.mutation(internal.support.applyIncoming, {
      tenantId,
      channel: "webhook_new",
      now: Date.now(),
      ingestSince: null,
      domain: "acme.freshdesk.com",
      tickets: [{ ...ticket("77", "LAP-100", Date.now()), url: "https://acme.freshdesk.com/helpdesk/tickets/77" }],
    });
    const connected = await viewer.query(api.support.forAsset, { assetId });
    expect(connected.connector).toEqual({
      connected: true,
      domain: "acme.freshdesk.com",
      newTicketUrl: "https://acme.freshdesk.com/a/tickets/new",
    });
    const hrefs = Object.fromEntries(connected.tickets.map((row) => [row.external.freshdeskTicketId, row.href]));
    expect(hrefs["4321"]).toBe("https://acme.freshdesk.com/a/tickets/4321");
    expect(hrefs["77"]).toBe("https://acme.freshdesk.com/helpdesk/tickets/77");
    expect(JSON.stringify(connected)).not.toContain(API_KEY);
    expect(JSON.stringify(connected)).not.toContain(WEBHOOK_SECRET);
    await expect(
      viewer.action(api.support.linkManual, { freshdeskTicketId: "5555", subject: "x", assetTag: "LAP-100" }),
    ).rejects.toThrow(/Missing permission/);
    await expect(inventory.query(api.support.forAsset, { assetId })).rejects.toThrow(/Missing permission/);

    await admin.mutation(api.support.updateSettings, { enabled: false, domain: "acme.freshdesk.com" });
    const off = await admin.query(api.support.forAsset, { assetId });
    expect(off.connector.connected).toBe(false);
    expect(off.tickets.every((row) => row.href === null)).toBe(true);
    expect(off.tickets).toHaveLength(2);
  });

  test("keeps Freshdesk secrets off the admin query and loads samples without creating assets", async () => {
    const { t, admin } = await boot();
    await expect(admin.mutation(api.support.updateSettings, { enabled: true, domain: "https://evil.example" })).rejects.toThrow(
      /freshdesk.com/i,
    );
    await admin.mutation(api.support.updateSettings, {
      enabled: true,
      domain: "https://acme.freshdesk.com/helpdesk",
      assetTagField: "cf_asset_tag",
      apiKey: API_KEY,
      webhookSecret: WEBHOOK_SECRET,
    });
    const settings = await admin.query(api.support.getSettings, {});
    expect(settings.domain).toBe("acme.freshdesk.com");
    expect(settings.apiKeyConfigured).toBe(true);
    expect(settings.apiKeyLast4).toBe("alue");
    expect(settings.webhookSecretLast4).toBe("cret");
    expect(JSON.stringify(settings)).not.toContain(API_KEY);
    expect(JSON.stringify(settings)).not.toContain(WEBHOOK_SECRET);
    const audits = await t.run(async (ctx) => {
      return await ctx.db
        .query("auditEvents")
        .withIndex("by_action", (q) => q.eq("action", "admin.freshdesk_settings_updated"))
        .take(5);
    });
    expect(JSON.stringify(audits)).not.toContain(API_KEY);
    expect(JSON.stringify(audits)).not.toContain(WEBHOOK_SECRET);

    await expect(admin.mutation(api.support.loadSample, {})).rejects.toThrow(/localhost preview|fixtures/i);
    const tenantId = await companyId(admin);
    process.env.ITAM_FRESHDESK_DRY_RUN = "fixtures";
    try {
      const sample = await admin.mutation(api.support.loadSample, {});
      expect(sample.assetsCreated).toBe(0);
      expect(sample.inserted).toBeGreaterThan(0);
      expect((await admin.query(api.assets.list, {})).assets).toEqual([]);
      const ghost = (await admin.query(api.support.overview, {})).tickets.find(
        (row) => row.external.freshdeskTicketId === "fixture-ghost",
      );
      expect(ghost?.itam.links).toEqual([]);
      await makeAsset(admin, "LAP-REVIEW", "Sample review");
      await makeAsset(admin, "LAP-100", "Sample link");
      const second = await admin.mutation(api.support.loadSample, {});
      expect(second.inserted).toBe(0);
      expect(second.assetsCreated).toBe(0);
      const result = await t.action(internal.support.syncCompany, { tenantId });
      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.stats.assetsCreated).toBe(0);
      }
    } finally {
      delete process.env.ITAM_FRESHDESK_DRY_RUN;
    }
    const review = (await admin.query(api.support.overview, {})).reviews.find((row) => row.assetTag === "LAP-REVIEW");
    expect(review?.status).toBe("open");
    expect(review?.qualifyingTicketCount).toBe(5);
    const asset = (await admin.query(api.assets.list, {})).assets.find((row) => row.assetTag === "LAP-REVIEW");
    expect(asset?.status).toBe("in_stock");
    expect((await admin.query(api.assets.list, {})).assets).toHaveLength(2);

    process.env.ITAM_FRESHDESK_DRY_RUN = "fail";
    try {
      const failed = await t.action(internal.support.syncCompany, { tenantId });
      expect(failed.ok).toBe(false);
    } finally {
      delete process.env.ITAM_FRESHDESK_DRY_RUN;
    }
    const health = await admin.query(api.support.getSettings, {});
    expect(health.lastSync?.status).toBe("failed");
    expect(health.lastSync?.error).toMatch(/401/);
    expect(JSON.stringify(health)).not.toContain(API_KEY);
  });
});

describe("freshdesk ticket lookup on manual link (#58)", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  test("reads ticket numbers and links on the company domain only", () => {
    expect(parseFreshdeskTicketRef("1234", "acme.freshdesk.com")).toEqual({ ok: true, freshdeskTicketId: "1234" });
    expect(parseFreshdeskTicketRef(" #1234 ", null)).toEqual({ ok: true, freshdeskTicketId: "1234" });
    for (const link of [
      "https://acme.freshdesk.com/a/tickets/1234",
      "https://ACME.freshdesk.com/helpdesk/tickets/1234?tab=notes",
      "acme.freshdesk.com/support/tickets/1234",
      "https://acme.freshdesk.com/a/tickets/1234/edit",
    ]) {
      expect(parseFreshdeskTicketRef(link, "acme.freshdesk.com")).toEqual({ ok: true, freshdeskTicketId: "1234" });
    }
    const foreign = parseFreshdeskTicketRef("https://other.freshdesk.com/a/tickets/1234", "acme.freshdesk.com");
    expect(foreign.ok).toBe(false);
    expect(!foreign.ok && foreign.error).toMatch(/other\.freshdesk\.com.*acme\.freshdesk\.com/);
    expect(parseFreshdeskTicketRef("https://evil.example/a/tickets/1", null).ok).toBe(false);
    expect(parseFreshdeskTicketRef("https://acme.freshdesk.com/a/contacts/1", "acme.freshdesk.com").ok).toBe(false);
    expect(parseFreshdeskTicketRef("https://user:pw@acme.freshdesk.com/a/tickets/1", "acme.freshdesk.com").ok).toBe(false);
    expect(parseFreshdeskTicketRef("manual-1", null).ok).toBe(false);
    expect(parseFreshdeskTicketRef("", null).ok).toBe(false);
    // Freshdesk's simple webhook content names a custom field ticket_<key>.
    const simple = parseFreshdeskTicket(
      { freshdesk_webhook: { ticket_id: 12, ticket_subject: "Noise", ticket_cf_device_tag: "LAP-100" } },
      "cf_device_tag",
    );
    expect(simple?.explicitTags).toContain("LAP-100");
  });

  test("single-ticket fetch types every failure and never throws", async () => {
    const config = { domain: "acme.freshdesk.com", apiKey: API_KEY, assetTagField: null };
    const reply = (status: number, body: unknown = {}, headers: Record<string, string> = {}) =>
      (async () => new Response(JSON.stringify(body), { status, headers })) as typeof fetch;
    expect(await fetchFreshdeskTicket(config, "9", reply(404))).toMatchObject({ ok: false, kind: "not_found" });
    expect(await fetchFreshdeskTicket(config, "9", reply(401))).toMatchObject({ ok: false, kind: "auth" });
    expect(await fetchFreshdeskTicket(config, "9", reply(429, {}, { "retry-after": "30" }))).toMatchObject({
      ok: false,
      kind: "rate_limited",
      retryAfterSeconds: 30,
    });
    expect(await fetchFreshdeskTicket(config, "9", reply(503))).toMatchObject({ ok: false, kind: "unavailable" });
    expect(await fetchFreshdeskTicket(config, "9", reply(200, { id: 9, deleted: true }))).toMatchObject({
      ok: false,
      kind: "not_found",
    });
    const thrown = (async () => {
      throw new Error(`boom ${API_KEY}`);
    }) as typeof fetch;
    expect(await fetchFreshdeskTicket(config, "9", thrown)).toMatchObject({ ok: false, kind: "unavailable" });
    const found = await fetchFreshdeskTicket(
      config,
      "9",
      reply(200, { id: 9, subject: "Screen dead", status: 6, created_at: "2026-11-01T10:00:00Z" }),
    );
    expect(found).toMatchObject({ ok: true, ticket: { subject: "Screen dead", status: "Waiting on Customer" } });
    const check = await checkFreshdeskConnection(config, reply(401));
    expect(check.ok).toBe(false);
    expect(JSON.stringify(check)).not.toContain(API_KEY);
    expect(await checkFreshdeskConnection(config, reply(200, { contact: { name: "Ada" } }))).toEqual({
      ok: true,
      agentName: "Ada",
    });
  });

  test("a connected link stores Freshdesk's subject and status; bad lookups write nothing", async () => {
    const { t, admin } = await boot();
    const assetId = await makeAsset(admin, "LAP-100", "Desk laptop");
    await admin.mutation(api.support.updateSettings, {
      enabled: true,
      domain: "acme.freshdesk.com",
      apiKey: API_KEY,
      webhookSecret: WEBHOOK_SECRET,
    });
    const calls: string[] = [];
    let mode: "ok" | "missing" | "limited" | "auth" = "ok";
    vi.stubGlobal("fetch", (async (input: RequestInfo | URL) => {
      const url = String(input);
      calls.push(url);
      if (mode === "missing") {
        return new Response("{}", { status: 404 });
      }
      if (mode === "limited") {
        return new Response("{}", { status: 429, headers: { "retry-after": "12" } });
      }
      if (mode === "auth") {
        return new Response("{}", { status: 401 });
      }
      return new Response(
        JSON.stringify({ id: 4321, subject: "Hinge cracked", status: 3, created_at: "2026-11-01T10:00:00Z" }),
        { status: 200 },
      );
    }) as typeof fetch);

    const linked = await admin.action(api.support.linkManual, {
      freshdeskTicketId: "https://acme.freshdesk.com/a/tickets/4321",
      subject: "typed subject is ignored",
      assetTag: "LAP-100",
    });
    expect(calls).toEqual(["https://acme.freshdesk.com/api/v2/tickets/4321"]);
    expect(linked).toMatchObject({ linked: true, verified: true, subject: "Hinge cracked", status: "Pending" });
    const tab = await admin.query(api.support.forAsset, { assetId });
    expect(tab.tickets[0]?.external).toMatchObject({ subject: "Hinge cracked", status: "Pending" });
    expect(tab.tickets[0]?.external.openedAt).toBe(Date.parse("2026-11-01T10:00:00Z"));

    await expect(
      admin.action(api.support.linkManual, {
        freshdeskTicketId: "https://other.freshdesk.com/a/tickets/4321",
        assetTag: "LAP-100",
      }),
    ).rejects.toThrow(/other\.freshdesk\.com/);
    expect(calls).toHaveLength(1);

    const before = await t.run(async (ctx) => ({
      tickets: (await ctx.db.query("tickets").collect()).length,
      links: (await ctx.db.query("ticketAssetLinks").collect()).length,
      asset: await ctx.db.get(assetId),
    }));
    mode = "missing";
    await expect(
      admin.action(api.support.linkManual, { freshdeskTicketId: "999", assetTag: "LAP-100" }),
    ).rejects.toThrow(/999 was not found in acme\.freshdesk\.com/);
    mode = "limited";
    await expect(
      admin.action(api.support.linkManual, { freshdeskTicketId: "998", assetTag: "LAP-100" }),
    ).rejects.toThrow(/rate limiting.*12 seconds/);
    mode = "auth";
    const authError = admin.action(api.support.linkManual, { freshdeskTicketId: "997", assetTag: "LAP-100" });
    await expect(authError).rejects.toThrow(/rejected the saved API key/);
    const after = await t.run(async (ctx) => ({
      tickets: (await ctx.db.query("tickets").collect()).length,
      links: (await ctx.db.query("ticketAssetLinks").collect()).length,
      asset: await ctx.db.get(assetId),
    }));
    expect(after).toEqual(before);

    // Re-linking a stored ticket refreshes Freshdesk's display fields, not Nidus's.
    mode = "ok";
    const tenantId = await companyId(admin);
    const ticketId = tab.tickets[0]!.id;
    await admin.mutation(api.support.classify, { ticketId, classification: "hardware" });
    await t.run(async (ctx) => ctx.db.patch(ticketId, { status: "Open", subject: "stale" }));
    const again = await admin.action(api.support.linkManual, { freshdeskTicketId: "4321", assetTag: "LAP-100" });
    expect(again).toMatchObject({ linked: false, verified: true, subject: "Hinge cracked", status: "Pending" });
    const refreshed = await admin.query(api.support.getTicket, { ticketId });
    expect(refreshed.itam.classification).toBe("hardware");
    expect(refreshed.external.status).toBe("Pending");
    expect(tenantId).toBeTruthy();
  });

  test("without a connector the typed subject is required and nothing calls Freshdesk", async () => {
    const { admin } = await boot();
    await makeAsset(admin, "LAP-100", "Desk laptop");
    const fetchSpy = vi.fn();
    vi.stubGlobal("fetch", fetchSpy);
    await expect(
      admin.action(api.support.linkManual, { freshdeskTicketId: "55", assetTag: "LAP-100" }),
    ).rejects.toThrow(/Enter the ticket subject/);
    const linked = await admin.action(api.support.linkManual, {
      freshdeskTicketId: "#55",
      subject: "Fan noise",
      assetTag: "LAP-100",
    });
    expect(linked).toMatchObject({ linked: true, verified: false, subject: "Fan noise", freshdeskTicketId: "55" });
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(await admin.action(api.support.testConnection, {})).toMatchObject({ ok: false });
  });
});
