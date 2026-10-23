import AsyncStorage from "@react-native-async-storage/async-storage";

const KEY = "itam.offlineCounts.v1";

export type CountLineDraft = {
  clientLineKey: string;
  scannedCode: string;
  countedQuantity: number;
  note?: string;
};

export type CountDraft = {
  clientSessionKey: string;
  locationCode: string;
  lines: CountLineDraft[];
};

export async function loadCountDraft(): Promise<CountDraft> {
  const raw = await AsyncStorage.getItem(KEY);
  if (!raw) {
    return freshDraft();
  }
  try {
    const parsed = JSON.parse(raw) as CountDraft;
    if (!parsed.clientSessionKey || !Array.isArray(parsed.lines)) {
      return freshDraft();
    }
    return parsed;
  } catch {
    return freshDraft();
  }
}

export async function saveCountDraft(draft: CountDraft) {
  await AsyncStorage.setItem(KEY, JSON.stringify(draft));
}

export async function clearCountDraft() {
  await AsyncStorage.removeItem(KEY);
}

export function freshDraft(): CountDraft {
  return {
    clientSessionKey: `count-${Date.now().toString(36)}`,
    locationCode: "",
    lines: [],
  };
}
