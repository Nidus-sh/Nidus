import { api } from "@itam/convex/api";
import { normalizeCompanySlug, resolveRequestHost } from "@itam/shared";
import { ConvexHttpClient } from "convex/browser";
import { apexFromEnv } from "~/lib/company-host";
import { faviconSource, faviconVersion } from "~/lib/favicon";
import { buildManifest, type ManifestCompany } from "~/lib/pwa-manifest";

async function companyFor(slug: string): Promise<ManifestCompany | null> {
  if (!slug || import.meta.env.VITE_CONVEX_URL.includes("placeholder.convex")) {
    return null;
  }
  try {
    const convex = new ConvexHttpClient(import.meta.env.VITE_CONVEX_URL);
    const branding = await convex.query(api.tenants.previewBySlug, { slug });
    if (!branding) return null;
    return {
      slug: branding.slug,
      name: branding.name,
      brandName: branding.brandName,
      primaryColor: branding.primaryColor,
      hasIcon: faviconSource(branding) !== null,
      iconVersion: faviconVersion(branding),
    };
  } catch {
    return null;
  }
}

/**
 * `/manifest.webmanifest` (and the older `/site.webmanifest`) for the request
 * host. Public branding only (the same fields the sign-in page shows); no
 * session is read, so the response is safe to cache briefly at the edge.
 */
export async function manifestResponse(request: Request): Promise<Response> {
  const url = new URL(request.url);
  const hostHeader = request.headers.get("x-forwarded-host") || request.headers.get("host") || url.host;
  const host = resolveRequestHost(hostHeader, apexFromEnv());
  const company = host.kind === "company" ? await companyFor(normalizeCompanySlug(host.slug)) : null;
  return new Response(JSON.stringify(buildManifest(host, company), null, 2), {
    headers: {
      "content-type": "application/manifest+json; charset=utf-8",
      "cache-control": "public, max-age=300",
      "x-content-type-options": "nosniff",
    },
  });
}
