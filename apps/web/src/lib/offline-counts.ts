import { createOfflineCountDraft, parseOfflineCountDraft, type OfflineCountDraft } from "@itam/shared";

const KEY = "itam.offlineCounts.v1";

export function loadWebCountDraft(): OfflineCountDraft {
  if (typeof window === "undefined") {
    return createOfflineCountDraft();
  }
  return parseOfflineCountDraft(window.localStorage.getItem(KEY));
}

export function saveWebCountDraft(draft: OfflineCountDraft) {
  window.localStorage.setItem(KEY, JSON.stringify(draft));
}
