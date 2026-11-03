/**
 * Where the field app opens when someone taps a push notification.
 *
 * The server sends `data: { href, notificationId }`. Hrefs are web paths
 * (`/asset/<id>`, `/dashboard`, `/admin/...`). The phone has only the asset
 * screen and the inbox, so an asset link opens the asset and everything
 * else (including admin and platform links, which the field app never
 * shows) opens the inbox. Anything malformed also falls back to the inbox.
 */
export type FieldPushRoute = { pathname: "/asset/[id]"; params: { id: string } } | { pathname: "/inbox" };

const ASSET_HREF = /^\/assets?\/([A-Za-z0-9_-]{1,64})\/?$/;

export function fieldRouteForPush(data: unknown): FieldPushRoute {
  const href =
    data && typeof data === "object" && typeof (data as { href?: unknown }).href === "string"
      ? (data as { href: string }).href.trim()
      : "";
  const match = ASSET_HREF.exec(href.split(/[?#]/)[0] ?? "");
  if (match) {
    return { pathname: "/asset/[id]", params: { id: match[1]! } };
  }
  return { pathname: "/inbox" };
}

/** The data payload the server attaches to every field push. */
export function fieldPushData(args: { href?: string | null; notificationId: string }) {
  return { href: args.href ?? "", notificationId: args.notificationId };
}

/** Android channel the app creates at registration; pushes name it so they show as alerts. */
export const FIELD_PUSH_CHANNEL_ID = "alerts";

/** One Expo push message per device token, each carrying the tap target. */
export function buildFieldPushMessages(args: {
  tokens: string[];
  title: string;
  body: string;
  href?: string | null;
  notificationId: string;
}) {
  const data = fieldPushData(args);
  return args.tokens.map((to) => ({
    to,
    title: args.title,
    body: args.body,
    data,
    sound: "default" as const,
    priority: "high" as const,
    channelId: FIELD_PUSH_CHANNEL_ID,
  }));
}
