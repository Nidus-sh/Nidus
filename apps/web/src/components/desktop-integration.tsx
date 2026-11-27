import { api } from "@itam/convex/api";
import { usePaginatedQuery, useQuery } from "convex/react";
import { useEffect, useRef, useState } from "react";
import { desktop, type DesktopChromeKind } from "~/lib/desktop";

/** The desktop OS when running in the desktop app, else null (always null on the server and first render). */
export function useDesktopKind(): DesktopChromeKind | null {
  const [kind, setKind] = useState<DesktopChromeKind | null>(null);
  useEffect(() => {
    const value = document.documentElement.getAttribute("data-desktop");
    setKind(value === "mac" || value === "windows" || value === "linux" ? value : null);
  }, []);
  return kind;
}

/**
 * Inside the app shell, in the desktop app only: styles the window as a
 * desktop app (`desktop-shell` on <html>, see app.css), keeps the Dock or
 * launcher badge at the unread alert count, and shows a native notification
 * for each new alert while the app is open. Clicking one opens the Inbox.
 */
export function DesktopIntegration({ canReadAlerts }: { canReadAlerts: boolean }) {
  const kind = useDesktopKind();
  const on = kind !== null && canReadAlerts;
  const unread = useQuery(api.notifications.unreadCount, on ? {} : "skip");
  const latest = usePaginatedQuery(api.notifications.inbox, on ? { view: "unread" } : "skip", { initialNumItems: 1 });
  const seen = useRef<string | null | undefined>(undefined);

  useEffect(() => {
    if (!kind) return;
    document.documentElement.classList.add("desktop-shell");
    return () => {
      document.documentElement.classList.remove("desktop-shell");
      desktop()?.setBadge?.(0);
    };
  }, [kind]);

  useEffect(() => {
    if (unread) desktop()?.setBadge?.(unread.count);
  }, [unread]);

  const newest = latest.results[0] as { id?: string; _id?: string; title?: string; body?: string } | undefined;
  const newestId = newest ? (newest.id ?? newest._id ?? null) : null;
  useEffect(() => {
    if (latest.status === "LoadingFirstPage") return;
    // The first answer is what was already unread; only later arrivals notify.
    if (seen.current === undefined) {
      seen.current = newestId;
      return;
    }
    if (newestId && newestId !== seen.current && newest) {
      desktop()?.notify?.({ title: newest.title ?? "New alert", body: newest.body ?? "", path: "/inbox" });
    }
    seen.current = newestId;
  }, [latest.status, newestId, newest]);

  return null;
}
