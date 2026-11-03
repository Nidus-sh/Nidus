import {
  createOfflineCountDraft,
  parseOfflineCountDraft,
  type OfflineCountDraft,
} from "@itam/shared";
import AsyncStorage from "@react-native-async-storage/async-storage";

const KEY = "itam.offlineCounts.v1";

export async function loadCountDraft(): Promise<OfflineCountDraft> {
  const raw = await AsyncStorage.getItem(KEY);
  return parseOfflineCountDraft(raw);
}

export async function saveCountDraft(draft: OfflineCountDraft) {
  await AsyncStorage.setItem(KEY, JSON.stringify(draft));
}

export async function clearCountDraft() {
  await AsyncStorage.removeItem(KEY);
}

export { createOfflineCountDraft };

const LAST_SESSION_KEY = "itam.lastSyncedCountSession.v1";

/** The server id of the count this device synced last, for adding photos after sync. */
export async function loadLastSyncedSession(): Promise<string | null> {
  return AsyncStorage.getItem(LAST_SESSION_KEY);
}

export async function saveLastSyncedSession(sessionId: string) {
  await AsyncStorage.setItem(LAST_SESSION_KEY, sessionId);
}
