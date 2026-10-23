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
