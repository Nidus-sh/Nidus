import { buildMarketingHead, normalizeOrigin } from "~/lib/seo";

/** Canonical origin for this build. Production builds set VITE_SITE_URL=https://nidus.sh. */
export function siteOrigin(): string {
  const value = import.meta.env.VITE_SITE_URL;
  return normalizeOrigin(typeof value === "string" ? value : undefined);
}

export function marketingHead(path: string, extraJsonLd: readonly unknown[] = []) {
  return buildMarketingHead(siteOrigin(), path, extraJsonLd);
}
