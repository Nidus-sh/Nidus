import { DEFAULT_APEX_DOMAIN } from "./company";
import {
  ACK_REMINDER_HOURS,
  QUIET_HOUR_END_UTC,
  QUIET_HOUR_START_UTC,
  isQuietHours,
} from "./reporting";
import {
  RELIABILITY_QUALIFYING_THRESHOLD,
  RELIABILITY_RECURRING_THRESHOLD,
  RELIABILITY_WINDOW_DAYS,
} from "./model";

/**
 * Safe defaults match the hard-coded product rules. An empty settings row
 * behaves the same as the build before these tenets were editable.
 */
export type PlatformTenets = {
  discovery: {
    requireHumanApproval: boolean;
    neverAutoRetireOnAbsence: boolean;
  };
  freshdesk: {
    windowDays: number;
    qualifyingCount: number;
    reviewsNeverAutoRetire: boolean;
    recurringThreshold: number;
  };
  custody: {
    acknowledgmentRequired: boolean;
    intunePrimaryUserSuggestionOnly: boolean;
  };
  operations: {
    countSyncNeverAutoCreates: boolean;
    adjustmentsNeedApproval: boolean;
  };
  catalog: {
    softArchiveOnly: boolean;
    serialOptional: boolean;
    tagUniquePerCompany: boolean;
  };
  notifications: {
    quietHourStartUtc: number;
    quietHourEndUtc: number;
    digestHourUtc: number;
    digestMinuteUtc: number;
    ackReminderHours: number[];
  };
  signup: {
    /** Null keeps the env / first-company rule. */
    publicEnabled: boolean | null;
    /** Empty uses ITAM_APEX_DOMAIN, then nidus.sh. */
    apexDomain: string;
  };
  billing: {
    /**
     * Apple in-app purchase in the iOS/Mac app (#100). Off until an operator
     * turns it on; while off, no new App Store purchase can start, and
     * subscriptions already bought keep syncing from Apple.
     */
    appStoreEnabled: boolean;
  };
};

export type CompanyTenetOverride = {
  discovery?: Partial<PlatformTenets["discovery"]>;
  freshdesk?: Partial<PlatformTenets["freshdesk"]>;
  custody?: Partial<PlatformTenets["custody"]>;
  operations?: Partial<PlatformTenets["operations"]>;
  catalog?: Partial<PlatformTenets["catalog"]>;
  notifications?: Partial<PlatformTenets["notifications"]>;
};

export const DEFAULT_TENETS: PlatformTenets = {
  discovery: {
    requireHumanApproval: true,
    neverAutoRetireOnAbsence: true,
  },
  freshdesk: {
    windowDays: RELIABILITY_WINDOW_DAYS,
    qualifyingCount: RELIABILITY_QUALIFYING_THRESHOLD,
    reviewsNeverAutoRetire: true,
    recurringThreshold: RELIABILITY_RECURRING_THRESHOLD,
  },
  custody: {
    acknowledgmentRequired: true,
    intunePrimaryUserSuggestionOnly: true,
  },
  operations: {
    countSyncNeverAutoCreates: true,
    adjustmentsNeedApproval: true,
  },
  catalog: {
    softArchiveOnly: true,
    serialOptional: true,
    tagUniquePerCompany: true,
  },
  notifications: {
    quietHourStartUtc: QUIET_HOUR_START_UTC,
    quietHourEndUtc: QUIET_HOUR_END_UTC,
    digestHourUtc: 7,
    digestMinuteUtc: 15,
    ackReminderHours: [...ACK_REMINDER_HOURS],
  },
  signup: {
    publicEnabled: null,
    apexDomain: "",
  },
  billing: {
    appStoreEnabled: false,
  },
};

const APEX = /^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,}$|^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;

export function defaultTenets(): PlatformTenets {
  return JSON.parse(JSON.stringify(DEFAULT_TENETS)) as PlatformTenets;
}

function bool(value: unknown, fallback: boolean) {
  return typeof value === "boolean" ? value : fallback;
}

function intIn(value: unknown, fallback: number, min: number, max: number) {
  if (typeof value !== "number" || !Number.isInteger(value) || value < min || value > max) {
    return fallback;
  }
  return value;
}

function reminderHours(value: unknown, fallback: number[]) {
  if (!Array.isArray(value) || value.length < 1 || value.length > 3) {
    return [...fallback];
  }
  const hours: number[] = [];
  for (const entry of value) {
    if (typeof entry !== "number" || !Number.isInteger(entry) || entry < 1 || entry > 168) {
      return [...fallback];
    }
    if (hours.length > 0 && entry <= hours[hours.length - 1]!) {
      return [...fallback];
    }
    hours.push(entry);
  }
  return hours;
}

function apex(value: unknown, fallback: string) {
  if (typeof value !== "string") {
    return fallback;
  }
  const normalized = value.trim().toLowerCase().replace(/\.$/, "");
  if (!normalized) {
    return "";
  }
  if (normalized.includes("://") || normalized.includes("/") || normalized.includes(":")) {
    return fallback;
  }
  return APEX.test(normalized) ? normalized : fallback;
}

/** Drop invalid fields back to the safe default. Does not throw. */
export function normalizeTenets(value: unknown): PlatformTenets {
  const defaults = defaultTenets();
  const raw = value && typeof value === "object" ? (value as Record<string, unknown>) : {};
  const discovery = objectOf(raw.discovery);
  const freshdesk = objectOf(raw.freshdesk);
  const custody = objectOf(raw.custody);
  const operations = objectOf(raw.operations);
  const catalog = objectOf(raw.catalog);
  const notifications = objectOf(raw.notifications);
  const signup = objectOf(raw.signup);
  const billing = objectOf(raw.billing);
  return {
    discovery: {
      requireHumanApproval: bool(discovery.requireHumanApproval, defaults.discovery.requireHumanApproval),
      neverAutoRetireOnAbsence: bool(
        discovery.neverAutoRetireOnAbsence,
        defaults.discovery.neverAutoRetireOnAbsence,
      ),
    },
    freshdesk: {
      windowDays: intIn(freshdesk.windowDays, defaults.freshdesk.windowDays, 1, 365),
      qualifyingCount: intIn(freshdesk.qualifyingCount, defaults.freshdesk.qualifyingCount, 1, 100),
      reviewsNeverAutoRetire: bool(freshdesk.reviewsNeverAutoRetire, defaults.freshdesk.reviewsNeverAutoRetire),
      recurringThreshold: intIn(freshdesk.recurringThreshold, defaults.freshdesk.recurringThreshold, 0, 100),
    },
    custody: {
      acknowledgmentRequired: bool(custody.acknowledgmentRequired, defaults.custody.acknowledgmentRequired),
      intunePrimaryUserSuggestionOnly: bool(
        custody.intunePrimaryUserSuggestionOnly,
        defaults.custody.intunePrimaryUserSuggestionOnly,
      ),
    },
    operations: {
      countSyncNeverAutoCreates: bool(
        operations.countSyncNeverAutoCreates,
        defaults.operations.countSyncNeverAutoCreates,
      ),
      adjustmentsNeedApproval: bool(operations.adjustmentsNeedApproval, defaults.operations.adjustmentsNeedApproval),
    },
    catalog: {
      softArchiveOnly: bool(catalog.softArchiveOnly, defaults.catalog.softArchiveOnly),
      serialOptional: bool(catalog.serialOptional, defaults.catalog.serialOptional),
      tagUniquePerCompany: catalog.tagUniquePerCompany === false ? false : defaults.catalog.tagUniquePerCompany,
    },
    notifications: {
      quietHourStartUtc: intIn(notifications.quietHourStartUtc, defaults.notifications.quietHourStartUtc, 0, 23),
      quietHourEndUtc: intIn(notifications.quietHourEndUtc, defaults.notifications.quietHourEndUtc, 0, 23),
      digestHourUtc: intIn(notifications.digestHourUtc, defaults.notifications.digestHourUtc, 0, 23),
      digestMinuteUtc: intIn(notifications.digestMinuteUtc, defaults.notifications.digestMinuteUtc, 0, 59),
      ackReminderHours: reminderHours(notifications.ackReminderHours, defaults.notifications.ackReminderHours),
    },
    signup: {
      publicEnabled:
        signup.publicEnabled === null || typeof signup.publicEnabled === "boolean"
          ? (signup.publicEnabled as boolean | null)
          : defaults.signup.publicEnabled,
      apexDomain: apex(signup.apexDomain, defaults.signup.apexDomain),
    },
    billing: {
      appStoreEnabled: bool(billing.appStoreEnabled, defaults.billing.appStoreEnabled),
    },
  };
}

export function normalizeCompanyOverride(value: unknown): CompanyTenetOverride {
  if (!value || typeof value !== "object") {
    return {};
  }
  const merged = normalizeTenets({ ...defaultTenets(), ...(value as object) });
  const raw = value as Record<string, unknown>;
  const override: CompanyTenetOverride = {};
  if (objectPresent(raw.discovery)) override.discovery = merged.discovery;
  if (objectPresent(raw.freshdesk)) override.freshdesk = merged.freshdesk;
  if (objectPresent(raw.custody)) override.custody = merged.custody;
  if (objectPresent(raw.operations)) override.operations = merged.operations;
  if (objectPresent(raw.catalog)) override.catalog = merged.catalog;
  if (objectPresent(raw.notifications)) override.notifications = merged.notifications;
  return override;
}

export function mergeTenets(base: PlatformTenets, override: CompanyTenetOverride): PlatformTenets {
  return normalizeTenets({
    discovery: { ...base.discovery, ...override.discovery },
    freshdesk: { ...base.freshdesk, ...override.freshdesk },
    custody: { ...base.custody, ...override.custody },
    operations: { ...base.operations, ...override.operations },
    catalog: { ...base.catalog, ...override.catalog },
    notifications: {
      ...base.notifications,
      ...override.notifications,
      ackReminderHours: override.notifications?.ackReminderHours ?? base.notifications.ackReminderHours,
    },
    signup: base.signup,
    billing: base.billing,
  });
}

/**
 * Asset tags are the business key. `.unique()` lookups throw if two rows
 * share one, so this tenet cannot be turned off.
 */
export function tenetPatchError(value: unknown) {
  const raw = value && typeof value === "object" ? (value as Record<string, unknown>) : {};
  const catalog = objectOf(raw.catalog);
  if (catalog.tagUniquePerCompany === false) {
    return "Asset tags stay unique per company. Lookups use the tag as the business key.";
  }
  return null;
}

export function effectiveApexDomain(configured: string) {
  const saved = configured.trim().toLowerCase().replace(/\.$/, "");
  if (saved) {
    return saved;
  }
  const fromEnv = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env
    ?.ITAM_APEX_DOMAIN?.trim()
    .toLowerCase();
  if (fromEnv) {
    return fromEnv.replace(/\.$/, "");
  }
  return DEFAULT_APEX_DOMAIN;
}

export function companyUrl(slug: string, apex: string, siteUrl?: string | null) {
  const local = apex === "localhost" || apex.endsWith(".localhost") || apex === "127.0.0.1";
  let port = "";
  if (local && siteUrl) {
    const match = /^https?:\/\/[^/?#:]+:(\d+)/i.exec(siteUrl);
    const found = match?.[1];
    if (found && found !== "80" && found !== "443") {
      port = `:${found}`;
    }
  }
  return `${local ? "http" : "https"}://${slug}.${apex}${port}`;
}

/** True once the UTC clock has reached today's digest slot. Later runs stay idempotent. */
export function isDigestDue(nowMs: number, hourUtc: number, minuteUtc: number) {
  const date = new Date(nowMs);
  const slot = Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate(), hourUtc, minuteUtc, 0, 0);
  return nowMs >= slot;
}

/**
 * The digest goes out at the first run on or after its slot that is outside
 * quiet hours. Running inside quiet hours would fold alerts held that evening
 * into a digest that already went out. A slot set inside quiet hours sends at
 * the first run after they end.
 */
export function isDigestRunDue(
  nowMs: number,
  notifications: { digestHourUtc: number; digestMinuteUtc: number; quietHourStartUtc: number; quietHourEndUtc: number },
) {
  const { digestHourUtc, digestMinuteUtc, quietHourStartUtc, quietHourEndUtc } = notifications;
  if (isQuietHours(nowMs, quietHourStartUtc, quietHourEndUtc)) {
    return false;
  }
  const date = new Date(nowMs);
  const slot = Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate(), digestHourUtc, digestMinuteUtc, 0, 0);
  return nowMs >= slot || isQuietHours(slot, quietHourStartUtc, quietHourEndUtc);
}

function objectOf(value: unknown) {
  return value && typeof value === "object" ? (value as Record<string, unknown>) : {};
}

function objectPresent(value: unknown) {
  return Boolean(value && typeof value === "object" && !Array.isArray(value));
}
