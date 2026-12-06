import { api } from "@itam/convex/api";
import { normalizeCompanySlug } from "@itam/shared";
import { createFileRoute } from "@tanstack/react-router";
import { ConvexHttpClient } from "convex/browser";
import { fetchStoredFile } from "~/lib/file-store-server";
import { bytesToBase64, faviconTileSvg, iconPlan, defaultManifestIcon, iconTileSvg, manifestIconPlan, type CompanyIcon, redirectMaxAge } from "~/lib/favicon";

/** Largest image we inline into a background tile; bigger files are served as-is. */
const TILE_SOURCE_MAX_BYTES = 1024 * 1024;

function redirectTo(location: string, maxAge: number) {
  const seconds = redirectMaxAge(location, maxAge);
  return new Response(null, {
    status: 302,
    headers: { location, "cache-control": seconds > 0 ? `public, max-age=${seconds}` : "no-store" },
  });
}

async function loadIcon(slug: string): Promise<CompanyIcon | null> {
  if (!slug || import.meta.env.VITE_CONVEX_URL.includes("placeholder.convex")) {
    return null;
  }
  try {
    const convex = new ConvexHttpClient(import.meta.env.VITE_CONVEX_URL);
    return await convex.query(api.tenants.iconBySlug, { slug });
  } catch {
    return null;
  }
}

async function fetchSmall(url: string): Promise<ArrayBuffer | null> {
  try {
    const upstream = await fetchStoredFile(url);
    const length = Number(upstream.headers.get("content-length") ?? "0");
    if (!upstream.ok || length > TILE_SOURCE_MAX_BYTES) return null;
    const bytes = await upstream.arrayBuffer();
    return bytes.byteLength > TILE_SOURCE_MAX_BYTES ? null : bytes;
  } catch {
    return null;
  }
}

function svgResponse(svg: string, maxAge: number) {
  return new Response(svg, {
    headers: {
      "content-type": "image/svg+xml",
      "cache-control": `public, max-age=${maxAge}`,
      "x-content-type-options": "nosniff",
      "content-security-policy": "default-src 'none'; img-src data:; style-src 'unsafe-inline'",
    },
  });
}

/**
 * Tab and touch icon for a company host. The root head points company
 * subdomains here so the right icon shows on the first server render; the
 * client adds `?v=` when branding changes. Falls back to the Nidus icon.
 */
export const Route = createFileRoute("/company-icon/$slug")({
  server: {
    handlers: {
      GET: async ({ request, params }) => {
        const url = new URL(request.url);
        const touch = url.searchParams.has("touch");
        // Versioned URLs change whenever the icon does, so they can be cached longer.
        const maxAge = url.searchParams.has("v") ? 86400 : 300;
        const manifestPurpose = url.searchParams.get("manifest");
        if (manifestPurpose === "any" || manifestPurpose === "maskable") {
          const bg = url.searchParams.get("bg");
          const icon = await loadIcon(normalizeCompanySlug(params.slug));
          const plan = manifestIconPlan(icon, manifestPurpose, bg ? `#${bg}` : null);
          if (plan.kind === "default") {
            return redirectTo(plan.location, 300);
          }
          const bytes = await fetchSmall(plan.url);
          const svg = bytes
            ? iconTileSvg(`data:${plan.contentType};base64,${bytesToBase64(bytes)}`, plan.backgroundColor, plan.tile, 512)
            : null;
          return svg ? svgResponse(svg, maxAge) : redirectTo(defaultManifestIcon(manifestPurpose), 300);
        }
        const plan = iconPlan(await loadIcon(normalizeCompanySlug(params.slug)), touch);
        if (plan.kind !== "tile") {
          return redirectTo(plan.location, plan.kind === "default" ? 300 : maxAge);
        }
        try {
          const upstream = await fetchStoredFile(plan.url);
          const length = Number(upstream.headers.get("content-length") ?? "0");
          if (!upstream.ok || length > TILE_SOURCE_MAX_BYTES) {
            return redirectTo(plan.url, 300);
          }
          const bytes = await upstream.arrayBuffer();
          if (bytes.byteLength > TILE_SOURCE_MAX_BYTES) {
            return redirectTo(plan.url, 300);
          }
          const svg = faviconTileSvg(`data:${plan.contentType};base64,${bytesToBase64(bytes)}`, plan.backgroundColor);
          if (!svg) {
            return redirectTo(plan.url, 300);
          }
          return new Response(svg, {
            headers: {
              "content-type": "image/svg+xml",
              "cache-control": `public, max-age=${maxAge}`,
              "x-content-type-options": "nosniff",
              "content-security-policy": "default-src 'none'; img-src data:; style-src 'unsafe-inline'",
            },
          });
        } catch {
          return redirectTo(plan.url, 300);
        }
      },
    },
  },
});
