import { isCompanySlug, normalizeCompanySlug } from "@itam/shared";
import { httpRouter } from "convex/server";
import { internal } from "./_generated/api";
import { httpAction } from "./_generated/server";
import { createAuth } from "./auth";
import { runWithCompanySlug } from "./lib/companyRequest";

const http = httpRouter();
const path = "/api/auth";

const authRequestHandler = httpAction(async (ctx, request) => {
  const url = new URL(request.url);
  let slug = readCompanySlug(request);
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

export default http;

function readCompanySlug(request: Request) {
  const header = request.headers.get("x-itam-company")?.trim() ?? "";
  if (header && isCompanySlug(header)) {
    return normalizeCompanySlug(header);
  }
  const cookie = readCookie(request, "itam_company");
  if (cookie && isCompanySlug(cookie)) {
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
