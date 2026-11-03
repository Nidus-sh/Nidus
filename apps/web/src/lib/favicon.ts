/**
 * Pure helpers for tab icons: the default Nidus icon set, the per-company
 * `/company-icon/<slug>` route, and the padded tile used when a company sets
 * a favicon background color. No imports so `node --test` can load it.
 */

/** Default Nidus icon links, in the order the root head emits them. */
export const DEFAULT_ICON_LINKS = [
  { rel: "icon", href: "/favicon.ico", sizes: "48x48" },
  { rel: "icon", href: "/favicon.svg", type: "image/svg+xml" },
  { rel: "icon", href: "/favicon-32.png", type: "image/png", sizes: "32x32" },
  { rel: "apple-touch-icon", href: "/apple-touch-icon.png", sizes: "180x180" },
] as const;

export const DEFAULT_FAVICON_PATH = "/favicon.svg";
export const DEFAULT_TOUCH_ICON_PATH = "/apple-touch-icon.png";

/** Same-origin URL that serves a company's tab icon (or redirects to the default). */
export function companyIconPath(slug: string, options: { version?: string; touch?: boolean } = {}) {
  const params = new URLSearchParams();
  if (options.touch) params.set("touch", "1");
  if (options.version) params.set("v", options.version);
  const query = params.toString();
  return `/company-icon/${encodeURIComponent(slug)}${query ? `?${query}` : ""}`;
}

/** Icon links for a company host: the company route for the tab and touch icons. */
export function companyIconLinks(slug: string, version?: string) {
  return [
    { rel: "icon", href: companyIconPath(slug, { version }) },
    { rel: "apple-touch-icon", href: companyIconPath(slug, { version, touch: true }), sizes: "180x180" },
  ];
}

export type FaviconBranding = {
  faviconUrl?: string | null;
  faviconBackgroundColor?: string | null;
  faviconUseLogo?: boolean | null;
  logoUrl?: string | null;
};

/** The image a company's tab icon shows: favicon, else logo (when allowed), else null (Nidus default). */
export function faviconSource(branding: FaviconBranding | null | undefined): string | null {
  if (!branding) return null;
  if (branding.faviconUrl) return branding.faviconUrl;
  if ((branding.faviconUseLogo ?? true) && branding.logoUrl) return branding.logoUrl;
  return null;
}

/** Short stable cache-buster for the company icon route, from everything that changes the icon. */
export function faviconVersion(branding: FaviconBranding | null | undefined): string {
  const key = [
    branding?.faviconUrl ?? "",
    branding?.logoUrl ?? "",
    branding?.faviconBackgroundColor ?? "",
    String(branding?.faviconUseLogo ?? true),
  ].join("|");
  let hash = 5381;
  for (let index = 0; index < key.length; index += 1) {
    hash = ((hash << 5) + hash + key.charCodeAt(index)) >>> 0;
  }
  return hash.toString(36);
}

/** Corner radius and inset of the favicon tile, as fractions of its side. */
export const FAVICON_TILE = { radius: 0.22, padding: 0.12 } as const;

const HEX = /^#[0-9a-f]{6}$/;

/**
 * An SVG favicon: a rounded tile in `background` with the image inset by
 * FAVICON_TILE.padding. `imageHref` must be a data: URI (an SVG used as an
 * icon cannot load other URLs). Returns null for an invalid color.
 */
export function faviconTileSvg(imageHref: string, background: string): string | null {
  const color = background.trim().toLowerCase();
  if (!HEX.test(color) || !imageHref.startsWith("data:") || /["<>]/.test(imageHref)) {
    return null;
  }
  const size = 64;
  const radius = Math.round(size * FAVICON_TILE.radius);
  const inset = Math.round(size * FAVICON_TILE.padding);
  const inner = size - inset * 2;
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="0 0 ${size} ${size}" width="${size}" height="${size}">` +
    `<rect width="${size}" height="${size}" rx="${radius}" fill="${color}"/>` +
    `<image x="${inset}" y="${inset}" width="${inner}" height="${inner}" preserveAspectRatio="xMidYMid meet" href="${imageHref}" xlink:href="${imageHref}"/>` +
    `</svg>`
  );
}

/** Base64 for an ArrayBuffer, without Node's Buffer (runs in the Worker). */
export function bytesToBase64(bytes: ArrayBuffer | Uint8Array): string {
  const view = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  let binary = "";
  const chunk = 0x8000;
  for (let index = 0; index < view.length; index += chunk) {
    binary += String.fromCharCode(...view.subarray(index, index + chunk));
  }
  return btoa(binary);
}

export type CompanyIcon = {
  url: string;
  contentType: string | null;
  backgroundColor: string | null;
};

export type IconPlan =
  | { kind: "default"; location: string }
  | { kind: "redirect"; location: string }
  | { kind: "tile"; url: string; contentType: string; backgroundColor: string };

/**
 * How `/company-icon/<slug>` answers. Touch icons (iOS home screen) must be
 * PNG, so anything else uses the default touch icon. A background color wraps
 * the image in an SVG tile; otherwise the browser is sent to the file itself.
 */
export function iconPlan(icon: CompanyIcon | null, touch: boolean): IconPlan {
  const fallback = touch ? DEFAULT_TOUCH_ICON_PATH : DEFAULT_FAVICON_PATH;
  if (!icon) return { kind: "default", location: fallback };
  const type = (icon.contentType ?? "").toLowerCase();
  if (touch) {
    return type === "image/png" ? { kind: "redirect", location: icon.url } : { kind: "default", location: fallback };
  }
  if (icon.backgroundColor && HEX.test(icon.backgroundColor) && type.startsWith("image/")) {
    return { kind: "tile", url: icon.url, contentType: type, backgroundColor: icon.backgroundColor };
  }
  return { kind: "redirect", location: icon.url };
}
