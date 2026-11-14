import { canonicalAssetTag, isCompanySlug, LOCAL_PREVIEW_SLUG, normalizeCompanySlug, resolveRequestHost } from "@itam/shared";
import { httpRouter } from "convex/server";
import { internal } from "./_generated/api";
import { httpAction } from "./_generated/server";
import { createAuth } from "./auth";
import { runWithCompanySlug } from "./lib/companyRequest";
import { localDevBypassEnabled } from "./lib/localDevBypass";
import { bearerToken, tokenMatches } from "./lib/freshdeskAuth";
import { parseFreshdeskTicket } from "./lib/freshdeskModel";

const http = httpRouter();
const path = "/api/auth";

const authRequestHandler = httpAction(async (ctx, request) => {
  const url = new URL(request.url);
  let slug = readCompanySlug(request);
  if (!slug) {
    const host = request.headers.get("x-forwarded-host") || request.headers.get("host") || "";
    const apex = await ctx.runQuery(internal.platform.apexDomain, {});
    const resolved = resolveRequestHost(host, apex.apexDomain);
    if (resolved.kind === "company") {
      slug = resolved.slug;
    }
  }
  if (!slug && url.pathname.includes("/callback/")) {
    const state = url.searchParams.get("state");
    if (state) {
      const found = await ctx.runQuery(internal.tenants.slugForSignInState, { state });
      slug = found.slug;
    }
  }
  return await runWithCompanySlug(slug, async () => {
    const auth = createAuth(ctx);
    const response = await auth.handler(request);
    if (slug) {
      const companySlug = slug;
      await rememberSignInState(request, response, async (state) => {
        await ctx.runMutation(internal.tenants.rememberSignInState, { state, slug: companySlug });
      });
    }
    return response;
  });
});

http.route({
  pathPrefix: `${path}/`,
  method: "GET",
  handler: authRequestHandler,
});
http.route({
  pathPrefix: `${path}/`,
  method: "POST",
  handler: authRequestHandler,
});
http.route({
  path: "/.well-known/openid-configuration",
  method: "GET",
  handler: httpAction(async () => {
    const site = process.env.CONVEX_SITE_URL ?? "";
    return Response.redirect(`${site}${path}/convex/.well-known/openid-configuration`);
  }),
});

/**
 * Stripe webhook (#98). The raw body and signature go to `stripe.receiveWebhook`,
 * which checks the signature before reading anything. Stripe retries on 5xx.
 */
http.route({
  path: "/stripe/webhook",
  method: "POST",
  handler: httpAction(async (ctx, request) => {
    const payload = await request.text();
    const result = await ctx.runAction(internal.stripe.receiveWebhook, {
      payload,
      signature: request.headers.get("stripe-signature"),
    });
    return new Response(JSON.stringify({ message: result.message }), {
      status: result.status,
      headers: { "content-type": "application/json" },
    });
  }),
});

const freshdeskCors = {
  "access-control-allow-origin": "*",
  "access-control-allow-headers": "authorization, content-type, x-itam-freshdesk-token",
  "access-control-allow-methods": "GET, POST, OPTIONS",
};

function freshdeskJson(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", ...freshdeskCors },
  });
}

function freshdeskSlug(request: Request, prefix: string) {
  const path = new URL(request.url).pathname.replace(/\/+$/, "");
  if (!path.startsWith(prefix)) {
    return null;
  }
  const slug = path.slice(prefix.length);
  if (!slug || slug.includes("/") || !isCompanySlug(slug)) {
    return null;
  }
  return normalizeCompanySlug(slug);
}

async function authorizeFreshdesk(
  ctx: { runQuery: (ref: typeof internal.support.webhookContext, args: { slug: string }) => Promise<WebhookContext> },
  request: Request,
  slug: string,
): Promise<{ ok: false; response: Response } | { ok: true; context: Extract<WebhookContext, { ok: true }> }> {
  const context = await ctx.runQuery(internal.support.webhookContext, { slug });
  if (!context.ok) {
    return { ok: false, response: freshdeskJson({ error: "Freshdesk webhook was not found." }, 404) };
  }
  const token = bearerToken(request);
  if (!(await tokenMatches(token, context.webhookSecret))) {
    return { ok: false, response: freshdeskJson({ error: "Unauthorized." }, 401) };
  }
  return { ok: true, context };
}

type WebhookContext = {
  ok: true;
  tenantId: import("./_generated/dataModel").Id<"tenants">;
  domain: string;
  assetTagField: string | null;
  ingestSince: number;
  webhookSecret: string;
} | { ok: false; reason: "missing" | "disabled" };

const freshdeskWebhook = httpAction(async (ctx, request): Promise<Response> => {
  const slug = freshdeskSlug(request, "/freshdesk/webhook/");
  if (!slug) {
    return freshdeskJson({ error: "Freshdesk webhook was not found." }, 404);
  }
  const auth = await authorizeFreshdesk(ctx, request, slug);
  if (!auth.ok) {
    return auth.response;
  }
  const text = await request.text();
  if (text.length > 100_000) {
    return freshdeskJson({ error: "Payload is too large." }, 413);
  }
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    return freshdeskJson({ error: "Freshdesk payload must be JSON." }, 400);
  }
  const record = body && typeof body === "object" ? (body as Record<string, unknown>) : null;
  const rows = Array.isArray(body) ? body : Array.isArray(record?.tickets) ? record.tickets : [body];
  if (rows.length > 20) {
    return freshdeskJson({ error: "Send new tickets in batches of 20." }, 400);
  }
  const tickets = [];
  for (const row of rows) {
    const ticket = parseFreshdeskTicket(row, auth.context.assetTagField);
    if (ticket) {
      tickets.push(ticket);
    }
  }
  if (tickets.length === 0) {
    return freshdeskJson({ error: "Freshdesk ticket id is required." }, 400);
  }
  const stats = await ctx.runMutation(internal.support.applyIncoming, {
    tenantId: auth.context.tenantId,
    channel: "webhook_new",
    tickets,
    now: Date.now(),
    ingestSince: auth.context.ingestSince,
    domain: auth.context.domain,
  });
  return freshdeskJson({
    inserted: stats.inserted,
    linked: stats.linked,
    reviewsOpened: stats.reviewsOpened,
    assetsCreated: stats.assetsCreated,
  });
});

const freshdeskSidebar = httpAction(async (ctx, request): Promise<Response> => {
  const slug = freshdeskSlug(request, "/freshdesk/sidebar/");
  if (!slug) {
    return freshdeskJson({ error: "Freshdesk webhook was not found." }, 404);
  }
  const auth = await authorizeFreshdesk(ctx, request, slug);
  if (!auth.ok) {
    return auth.response;
  }
  const url = new URL(request.url);
  if (request.method === "GET") {
    const lookup = await ctx.runQuery(internal.support.sidebarRead, {
      tenantId: auth.context.tenantId,
      assetTag: url.searchParams.get("assetTag") ?? "",
    });
    if (!lookup.found) {
      return freshdeskJson({ found: false });
    }
    return freshdeskJson({ found: true, asset: lookup.asset, supportHistory: lookup.supportHistory });
  }
  const text = await request.text();
  if (text.length > 100_000) {
    return freshdeskJson({ error: "Payload is too large." }, 413);
  }
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    return freshdeskJson({ error: "Freshdesk payload must be JSON." }, 400);
  }
  const record = body && typeof body === "object" ? (body as Record<string, unknown>) : null;
  const assetTag = typeof record?.assetTag === "string" ? record.assetTag : url.searchParams.get("assetTag") ?? "";
  if (!canonicalAssetTag(assetTag)) {
    return freshdeskJson({ found: false, linked: false });
  }
  const lookup = await ctx.runQuery(internal.support.sidebarRead, {
    tenantId: auth.context.tenantId,
    assetTag,
  });
  if (!lookup.found) {
    return freshdeskJson({ found: false, linked: false });
  }
  const ticket = parseFreshdeskTicket(record?.ticket ?? body, auth.context.assetTagField);
  if (!ticket) {
    return freshdeskJson({ error: "Freshdesk ticket id is required." }, 400);
  }
  const stats = await ctx.runMutation(internal.support.applyIncoming, {
    tenantId: auth.context.tenantId,
    channel: "sidebar",
    tickets: [ticket],
    now: Date.now(),
    ingestSince: null,
    domain: auth.context.domain,
    assetId: lookup.assetId,
  });
  const refreshed = await ctx.runQuery(internal.support.sidebarRead, {
    tenantId: auth.context.tenantId,
    assetTag,
  });
  return freshdeskJson({
    found: true,
    linked: stats.linked > 0,
    assetsCreated: stats.assetsCreated,
    asset: refreshed.found ? refreshed.asset : lookup.asset,
    supportHistory: refreshed.found ? refreshed.supportHistory : lookup.supportHistory,
  });
});

http.route({ pathPrefix: "/freshdesk/webhook/", method: "POST", handler: freshdeskWebhook });
http.route({
  pathPrefix: "/freshdesk/webhook/",
  method: "OPTIONS",
  handler: httpAction(async () => new Response(null, { status: 204, headers: freshdeskCors })),
});
http.route({ pathPrefix: "/freshdesk/sidebar/", method: "GET", handler: freshdeskSidebar });
http.route({ pathPrefix: "/freshdesk/sidebar/", method: "POST", handler: freshdeskSidebar });
http.route({
  pathPrefix: "/freshdesk/sidebar/",
  method: "OPTIONS",
  handler: httpAction(async () => new Response(null, { status: 204, headers: freshdeskCors })),
});

export default http;

/**
 * `local-preview` is a reserved slug, so it is never a real company. While the
 * localhost bypass is on it still routes, so password users an admin adds to
 * the local preview company can sign in (and test account security) locally.
 */
function routableSlug(value: string) {
  if (isCompanySlug(value)) {
    return true;
  }
  return normalizeCompanySlug(value) === LOCAL_PREVIEW_SLUG && localDevBypassEnabled();
}

function readCompanySlug(request: Request) {
  const header = request.headers.get("x-itam-company")?.trim() ?? "";
  if (header && routableSlug(header)) {
    return normalizeCompanySlug(header);
  }
  const cookie = readCookie(request, "itam_company");
  if (cookie && routableSlug(cookie)) {
    return normalizeCompanySlug(cookie);
  }
  return null;
}

function readCookie(request: Request, name: string) {
  const header = request.headers.get("cookie");
  if (!header) {
    return null;
  }
  for (const part of header.split(";")) {
    const [rawKey, ...rest] = part.trim().split("=");
    if (rawKey === name) {
      return decodeURIComponent(rest.join("="));
    }
  }
  return null;
}

async function rememberSignInState(
  request: Request,
  response: Response,
  save: (state: string) => Promise<void>,
) {
  const url = new URL(request.url);
  if (!url.pathname.includes("/sign-in")) {
    return;
  }
  let target = response.headers.get("location");
  if (!target && (response.headers.get("content-type") ?? "").includes("json")) {
    try {
      const body: unknown = await response.clone().json();
      if (body && typeof body === "object" && "url" in body && typeof body.url === "string") {
        target = body.url;
      }
    } catch {
      return;
    }
  }
  if (!target) {
    return;
  }
  let state: string | null = null;
  try {
    state = new URL(target).searchParams.get("state");
  } catch {
    return;
  }
  if (!state || state.length > 200) {
    return;
  }
  await save(state);
}
