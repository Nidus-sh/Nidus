import AsyncStorage from "@react-native-async-storage/async-storage";
import { api } from "@itam/convex/api";
import type { ConvexReactClient } from "convex/react";
import { Directory, File, Paths } from "expo-file-system";
import { useSyncExternalStore } from "react";
import { NETWORK_ERROR } from "./auth";
import { errorMessage } from "./data";
import { uploadToSignedUrl } from "./files";

/**
 * Trips and time saved on the device while Nidus can't be reached (#96).
 * They belong to one person on one backend (`account`), and are sent in order
 * when the app is back online or the person taps Send now.
 */

export type TripInput = Parameters<ConvexReactClient["mutation"]>[1] & Record<string, unknown>;
export type Draft = {
  id: string;
  kind: "trip" | "time";
  account: string;
  createdAt: number;
  input: Record<string, unknown>;
  photoCount: number;
  lastError?: string;
};

const KEY = "nidus.offlineDrafts";
const folder = new Directory(Paths.document, "OfflineDrafts");
let drafts: Draft[] = [];
let loaded = false;
let syncing = false;
const listeners = new Set<() => void>();
const notify = () => listeners.forEach((listener) => listener());

async function load() {
  if (loaded) return;
  loaded = true;
  try {
    drafts = JSON.parse((await AsyncStorage.getItem(KEY)) ?? "[]");
  } catch {
    drafts = [];
  }
  notify();
}
void load();

async function persist() {
  await AsyncStorage.setItem(KEY, JSON.stringify(drafts));
  notify();
}

const photo = (id: string, index: number) => new File(folder, `${id}-${index}.jpg`);

/** True when the failure means "no connection", so the entry should be kept as a draft. */
export function isOffline(error: unknown) {
  const message = errorMessage(error);
  return message === NETWORK_ERROR || /network|fetch|connection|offline|timed out/i.test(message);
}

export async function addDraft(kind: "trip" | "time", account: string, input: Record<string, unknown>, photoUris: string[] = []) {
  await load();
  const id = Math.random().toString(36).slice(2, 12);
  if (photoUris.length && !folder.exists) folder.create({ intermediates: true });
  photoUris.forEach((uri, index) => new File(uri).copy(photo(id, index)));
  drafts = [...drafts, { id, kind, account, createdAt: Date.now(), input, photoCount: photoUris.length }];
  await persist();
}

export async function discardDraft(id: string) {
  const draft = drafts.find((row) => row.id === id);
  if (draft) for (let i = 0; i < draft.photoCount; i += 1) if (photo(id, i).exists) photo(id, i).delete();
  drafts = drafts.filter((row) => row.id !== id);
  await persist();
}

/** Sends this account's drafts, oldest first. Stops at the first network failure. Returns how many went. */
export async function syncDrafts(convex: ConvexReactClient, account: string | null) {
  await load();
  if (!account || syncing) return 0;
  syncing = true;
  notify();
  let sent = 0;
  try {
    for (const draft of drafts.filter((row) => row.account === account).sort((a, b) => a.createdAt - b.createdAt)) {
      try {
        if (draft.kind === "trip") {
          const saved = await convex.mutation(api.mileage.create, draft.input as never);
          const tripId = (saved as { tripId: string }).tripId;
          const photos = Array.from({ length: draft.photoCount }, (_, i) => photo(draft.id, i)).filter((file) => file.exists);
          await discardDraft(draft.id);
          for (const [index, file] of photos.entries()) {
            const { uploadUrl } = await convex.mutation(api.mileage.uploadUrl, { tripId: tripId as never, kind: "photo" });
            const storageId = await uploadToSignedUrl(uploadUrl, file.uri, "image/jpeg").catch(() => null);
            if (storageId) {
              await convex
                .mutation(api.mileage.recordFile, { tripId: tripId as never, kind: "photo", storageId, fileName: `trip-${index + 1}.jpg`, contentType: "image/jpeg" })
                .catch(() => undefined);
            }
          }
        } else {
          await convex.mutation(api.timeEntries.create, draft.input as never);
          await discardDraft(draft.id);
        }
        sent += 1;
      } catch (error) {
        if (isOffline(error)) break;
        drafts = drafts.map((row) => (row.id === draft.id ? { ...row, lastError: errorMessage(error) } : row));
        await persist();
      }
    }
  } finally {
    syncing = false;
    notify();
  }
  return sent;
}

export function useDrafts(kind: "trip" | "time", account: string | null) {
  const all = useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => drafts,
  );
  return { drafts: all.filter((row) => row.kind === kind && row.account === account), syncing };
}
