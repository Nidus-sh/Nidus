/**
 * Alert links are written by backend jobs and shared with the field app, so
 * some use the app's paths (`/asset/<id>`). This maps them to web routes and
 * drops anything that is not a same-site path.
 */
export function alertWebHref(href: string | null | undefined): string | null {
  if (!href) return null;
  const value = href.trim();
  // Same-site paths only: no scheme, no protocol-relative `//host`, no backslash tricks.
  if (!value.startsWith("/") || value.startsWith("//") || value.includes("\\")) return null;
  const asset = /^\/asset\/([^/?#]+)\/?$/.exec(value);
  if (asset) return `/assets/${asset[1]}`;
  return value;
}

/** Short relative time for the inbox list: "just now", "5m", "3h", "2d", then a date. */
export function alertAge(createdAt: number, now: number): string {
  const seconds = Math.max(0, Math.round((now - createdAt) / 1000));
  if (seconds < 60) return "just now";
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.round(hours / 24);
  if (days < 7) return `${days}d ago`;
  return new Date(createdAt).toLocaleDateString(undefined, { month: "short", day: "numeric" });
}
