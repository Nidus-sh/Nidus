import AsyncStorage from "@react-native-async-storage/async-storage";
import { createContext, type ReactNode, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { routes } from "./routes";
import { useSession } from "./session";

export type RecentKind = "asset" | "stock" | "location" | "account" | "directoryPerson";
export type RecentItem = { kind: RecentKind; id: string; title: string; subtitle?: string | null };

const MAX_SEARCHES = 8;
const MAX_VIEWED = 12;

type RecentsValue = {
  searches: string[];
  viewed: RecentItem[];
  remember: (item: RecentItem) => void;
  rememberSearch: (term: string) => void;
  clear: () => void;
};

const RecentsContext = createContext<RecentsValue | null>(null);

/**
 * Recent searches and recently viewed records on this device, kept per backend
 * and per signed-in person so dev and prod (or two people) never mix.
 */
export function RecentsProvider({ children }: { children: ReactNode }) {
  const { backend, access } = useSession();
  const userId = access?.user?.id;
  const key = userId ? `nidus.recents.${backend.id}.${userId}` : null;
  const [searches, setSearches] = useState<string[]>([]);
  const [viewed, setViewed] = useState<RecentItem[]>([]);

  useEffect(() => {
    setSearches([]);
    setViewed([]);
    if (!key) return;
    void AsyncStorage.getItem(key).then((raw) => {
      if (!raw) return;
      try {
        const saved = JSON.parse(raw) as { searches?: string[]; viewed?: RecentItem[] };
        setSearches(saved.searches ?? []);
        setViewed(saved.viewed ?? []);
      } catch {
        // A corrupt entry starts fresh.
      }
    });
  }, [key]);

  const save = useCallback(
    (nextSearches: string[], nextViewed: RecentItem[]) => {
      if (key) void AsyncStorage.setItem(key, JSON.stringify({ searches: nextSearches, viewed: nextViewed }));
    },
    [key],
  );

  const value = useMemo<RecentsValue>(
    () => ({
      searches,
      viewed,
      remember: (item) => {
        setViewed((current) => {
          const next = [item, ...current.filter((row) => !(row.kind === item.kind && row.id === item.id))].slice(0, MAX_VIEWED);
          save(searches, next);
          return next;
        });
      },
      rememberSearch: (raw) => {
        const term = raw.trim();
        if (term.length < 2) return;
        setSearches((current) => {
          const next = [term, ...current.filter((row) => row.toLowerCase() !== term.toLowerCase())].slice(0, MAX_SEARCHES);
          save(next, viewed);
          return next;
        });
      },
      clear: () => {
        setSearches([]);
        setViewed([]);
        save([], []);
      },
    }),
    [searches, viewed, save],
  );

  return <RecentsContext.Provider value={value}>{children}</RecentsContext.Provider>;
}

export function useRecents() {
  const value = useContext(RecentsContext);
  if (!value) throw new Error("useRecents outside RecentsProvider");
  return value;
}

export function recentHref(item: RecentItem) {
  switch (item.kind) {
    case "asset":
      return routes.asset(item.id);
    case "stock":
      return routes.stock(item.id);
    case "location":
      return routes.location(item.id);
    case "account":
      return routes.person(item.id);
    case "directoryPerson":
      return routes.directoryPerson(item.id);
  }
}

export const RECENT_ICONS = {
  asset: "assets",
  stock: "inventory",
  location: "location",
  account: "person",
  directoryPerson: "person",
} as const;
