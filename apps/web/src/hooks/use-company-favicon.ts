import { useEffect, useMemo } from "react";
import { companyIconPath, faviconVersion, type FaviconBranding } from "~/lib/favicon";

type Saved = { element: HTMLLinkElement; href: string; type: string | null; sizes: string | null };

/**
 * Points the tab icon (and iOS touch icon) at the company's icon route while
 * mounted, and puts the original links back on unmount, so the marketing site
 * and operator console return to the Nidus icon. The server render already
 * uses the company route on company hosts; this adds a version so a new
 * upload shows without a reload, and covers `?company=` previews.
 */
export function useCompanyFavicon(branding: (FaviconBranding & { slug: string }) | null | undefined) {
  const slug = branding?.slug ?? null;
  const version = useMemo(() => (branding ? faviconVersion(branding) : null), [branding]);

  useEffect(() => {
    if (!slug || !version || typeof document === "undefined") {
      return;
    }
    const saved: Saved[] = [];
    for (const element of Array.from(document.head.querySelectorAll<HTMLLinkElement>('link[rel~="icon"], link[rel="apple-touch-icon"]'))) {
      saved.push({
        element,
        href: element.getAttribute("href") ?? "",
        type: element.getAttribute("type"),
        sizes: element.getAttribute("sizes"),
      });
      const touch = element.rel === "apple-touch-icon";
      element.setAttribute("href", companyIconPath(slug, { version, touch }));
      // The company icon may be PNG, SVG, or ICO; a stale type would make the browser skip it.
      element.removeAttribute("type");
      if (!touch) {
        element.removeAttribute("sizes");
      }
    }
    return () => {
      for (const { element, href, type, sizes } of saved) {
        element.setAttribute("href", href);
        if (type === null) element.removeAttribute("type");
        else element.setAttribute("type", type);
        if (sizes === null) element.removeAttribute("sizes");
        else element.setAttribute("sizes", sizes);
      }
    };
  }, [slug, version]);
}
