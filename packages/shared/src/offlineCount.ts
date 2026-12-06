export type OfflineCountLine = {
  clientLineKey: string;
  scannedCode: string;
  countedQuantity: number;
  note?: string;
};

export type OfflineCountDraft = {
  clientSessionKey: string;
  locationCode: string;
  lines: OfflineCountLine[];
  /**
   * Line keys the server already accepted. A large count syncs in batches;
   * accepted lines are locked so a resumed sync never sends a changed copy.
   */
  syncedLineKeys: string[];
  updatedAt: number;
};

/** The server accepts at most this many lines per `counts.sync` call. */
export const COUNT_SYNC_BATCH_SIZE = 40;

/** Most lines one offline count can hold on the device. */
export const OFFLINE_COUNT_MAX_LINES = 2000;

export function createOfflineCountDraft(now = Date.now()): OfflineCountDraft {
  return {
    clientSessionKey: `count-${now.toString(36)}-${randomSuffix()}`,
    locationCode: "",
    lines: [],
    syncedLineKeys: [],
    updatedAt: now,
  };
}

export function parseOfflineCountDraft(raw: string | null, now = Date.now()): OfflineCountDraft {
  if (!raw) {
    return createOfflineCountDraft(now);
  }
  try {
    const parsed = JSON.parse(raw) as Partial<OfflineCountDraft>;
    if (typeof parsed.clientSessionKey !== "string" || !Array.isArray(parsed.lines)) {
      return createOfflineCountDraft(now);
    }
    const lines: OfflineCountLine[] = [];
    for (const line of parsed.lines) {
      if (!line || typeof line.clientLineKey !== "string" || typeof line.scannedCode !== "string") {
        continue;
      }
      const counted = Number(line.countedQuantity);
      lines.push({
        clientLineKey: line.clientLineKey.slice(0, 80),
        scannedCode: line.scannedCode.slice(0, 80),
        countedQuantity: Number.isFinite(counted) ? Math.max(0, Math.floor(counted)) : 0,
        ...(typeof line.note === "string" && line.note.trim()
          ? { note: line.note.trim().slice(0, 200) }
          : {}),
      });
      if (lines.length === OFFLINE_COUNT_MAX_LINES) {
        break;
      }
    }
    const lineKeys = new Set(lines.map((line) => line.clientLineKey));
    const syncedLineKeys = Array.isArray(parsed.syncedLineKeys)
      ? [...new Set(parsed.syncedLineKeys.filter((key): key is string => typeof key === "string" && lineKeys.has(key)))]
      : [];
    return {
      clientSessionKey: parsed.clientSessionKey.slice(0, 80),
      locationCode: typeof parsed.locationCode === "string" ? parsed.locationCode.slice(0, 40) : "",
      lines,
      syncedLineKeys,
      updatedAt: typeof parsed.updatedAt === "number" ? parsed.updatedAt : now,
    };
  } catch {
    return createOfflineCountDraft(now);
  }
}

export function applyScanToDraft(
  draft: OfflineCountDraft,
  scannedCode: string,
  quantity = 1,
  now = Date.now(),
): OfflineCountDraft {
  const code = scannedCode.trim();
  if (!code || code.length > 80) {
    return draft;
  }
  if (code.toUpperCase().startsWith("LOC:")) {
    if (draft.syncedLineKeys.length > 0) {
      // Part of this count is on the server already; its location is fixed.
      return draft;
    }
    return {
      ...draft,
      locationCode: code.slice(4).trim().toUpperCase(),
      updatedAt: now,
    };
  }
  const amount = Number.isFinite(quantity) ? Math.max(1, Math.floor(quantity)) : 1;
  const synced = new Set(draft.syncedLineKeys);
  const existing = draft.lines.find(
    (line) => !synced.has(line.clientLineKey) && line.scannedCode.toUpperCase() === code.toUpperCase(),
  );
  if (existing) {
    return {
      ...draft,
      updatedAt: now,
      lines: draft.lines.map((line) =>
        line.clientLineKey === existing.clientLineKey
          ? { ...line, countedQuantity: line.countedQuantity + amount }
          : line,
      ),
    };
  }
  if (draft.lines.length >= OFFLINE_COUNT_MAX_LINES) {
    return draft;
  }
  return {
    ...draft,
    updatedAt: now,
    lines: [
      ...draft.lines,
      {
        clientLineKey: `line-${now.toString(36)}-${randomSuffix()}`,
        scannedCode: code,
        countedQuantity: amount,
      },
    ],
  };
}

export function setLineQuantity(
  draft: OfflineCountDraft,
  clientLineKey: string,
  quantity: number,
  now = Date.now(),
): OfflineCountDraft {
  const countedQuantity = Number.isFinite(quantity) ? Math.max(0, Math.floor(quantity)) : 0;
  if (draft.syncedLineKeys.includes(clientLineKey)) {
    return draft;
  }
  return {
    ...draft,
    updatedAt: now,
    lines: draft.lines.map((line) =>
      line.clientLineKey === clientLineKey ? { ...line, countedQuantity } : line,
    ),
  };
}

export function removeCountLine(
  draft: OfflineCountDraft,
  clientLineKey: string,
  now = Date.now(),
): OfflineCountDraft {
  if (draft.syncedLineKeys.includes(clientLineKey)) {
    return draft;
  }
  return {
    ...draft,
    updatedAt: now,
    lines: draft.lines.filter((line) => line.clientLineKey !== clientLineKey),
  };
}

export type CountSyncBatch = {
  /** Stable for the same lines, so a retried batch is recognizable in logs. */
  batchKey: string;
  lines: OfflineCountLine[];
};

/**
 * Split the lines the server has not accepted yet into batches of at most
 * `batchSize`. Each line keeps its own clientLineKey, which the server uses
 * as the idempotency key: resending a batch that partly landed skips the
 * lines already stored.
 */
export function planCountSyncBatches(
  draft: OfflineCountDraft,
  batchSize = COUNT_SYNC_BATCH_SIZE,
): CountSyncBatch[] {
  const size = Math.max(1, Math.min(COUNT_SYNC_BATCH_SIZE, Math.floor(batchSize)));
  const synced = new Set(draft.syncedLineKeys);
  const pending = draft.lines.filter((line) => !synced.has(line.clientLineKey));
  const batches: CountSyncBatch[] = [];
  for (let start = 0; start < pending.length; start += size) {
    const lines = pending.slice(start, start + size);
    batches.push({
      batchKey: `${draft.clientSessionKey}:${lines[0]!.clientLineKey}:${lines.length}`,
      lines,
    });
  }
  return batches;
}

/** Record that the server accepted these lines. */
export function markCountLinesSynced(
  draft: OfflineCountDraft,
  clientLineKeys: string[],
  now = Date.now(),
): OfflineCountDraft {
  const merged = new Set([...draft.syncedLineKeys, ...clientLineKeys]);
  return {
    ...draft,
    updatedAt: now,
    syncedLineKeys: draft.lines.map((line) => line.clientLineKey).filter((key) => merged.has(key)),
  };
}

export function isCountFullySynced(draft: OfflineCountDraft) {
  const synced = new Set(draft.syncedLineKeys);
  return draft.lines.length > 0 && draft.lines.every((line) => synced.has(line.clientLineKey));
}

export type CountSyncTotals = {
  sessionId: string | null;
  applied: number;
  skipped: number;
  unresolved: number;
  discrepancies: number;
  batchesSent: number;
};

export type CountSyncOutcome =
  | { status: "done"; draft: OfflineCountDraft; totals: CountSyncTotals }
  | { status: "partial"; draft: OfflineCountDraft; totals: CountSyncTotals; error: unknown };

/**
 * Send a draft's pending lines batch by batch. After each accepted batch the
 * draft is saved with those lines marked synced, so a crash or a dropped
 * connection resumes from the next batch. Stops at the first failure and
 * returns the progress so far; "done" only when every line is accepted.
 */
export async function runCountSyncBatches<SessionId extends string>(
  draft: OfflineCountDraft,
  send: (batch: CountSyncBatch) => Promise<{
    sessionId: SessionId;
    applied: number;
    skipped: number;
    unresolved: number;
    discrepancies: number;
  }>,
  save: (draft: OfflineCountDraft) => Promise<void>,
  options?: { batchSize?: number; now?: () => number },
): Promise<CountSyncOutcome> {
  const now = options?.now ?? Date.now;
  let current = draft;
  const totals: CountSyncTotals = {
    sessionId: null,
    applied: 0,
    skipped: 0,
    unresolved: 0,
    discrepancies: 0,
    batchesSent: 0,
  };
  for (const batch of planCountSyncBatches(current, options?.batchSize)) {
    try {
      const result = await send(batch);
      totals.sessionId = result.sessionId;
      totals.applied += result.applied;
      totals.skipped += result.skipped;
      totals.unresolved += result.unresolved;
      totals.discrepancies += result.discrepancies;
      totals.batchesSent += 1;
    } catch (error) {
      return { status: "partial", draft: current, totals, error };
    }
    current = markCountLinesSynced(
      current,
      batch.lines.map((line) => line.clientLineKey),
      now(),
    );
    await save(current);
  }
  return isCountFullySynced(current)
    ? { status: "done", draft: current, totals }
    : { status: "partial", draft: current, totals, error: new Error("Some lines were not synced.") };
}

function randomSuffix() {
  return Math.random().toString(36).slice(2, 8);
}
