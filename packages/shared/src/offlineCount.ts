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
  updatedAt: number;
};

export function createOfflineCountDraft(now = Date.now()): OfflineCountDraft {
  return {
    clientSessionKey: `count-${now.toString(36)}-${randomSuffix()}`,
    locationCode: "",
    lines: [],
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
      if (lines.length === 40) {
        break;
      }
    }
    return {
      clientSessionKey: parsed.clientSessionKey.slice(0, 80),
      locationCode: typeof parsed.locationCode === "string" ? parsed.locationCode.slice(0, 40) : "",
      lines,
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
    return {
      ...draft,
      locationCode: code.slice(4).trim().toUpperCase(),
      updatedAt: now,
    };
  }
  const amount = Number.isFinite(quantity) ? Math.max(1, Math.floor(quantity)) : 1;
  const existing = draft.lines.find((line) => line.scannedCode.toUpperCase() === code.toUpperCase());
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
  if (draft.lines.length >= 40) {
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
  return {
    ...draft,
    updatedAt: now,
    lines: draft.lines.filter((line) => line.clientLineKey !== clientLineKey),
  };
}

function randomSuffix() {
  return Math.random().toString(36).slice(2, 8);
}
