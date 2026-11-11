/**
 * Company time zone. An IANA name such as `America/Chicago`, set by an admin
 * on the Finance page. Unset means UTC, which is how everything worked before.
 *
 * Today it decides where a month starts and ends for the month-end report
 * (#72), the dates printed in that report, and the day and hour scheduled
 * reports run (#71). Only `Intl` is used, so it works in Convex, the Worker
 * and the browser with no time zone data of our own.
 */

export const DEFAULT_TIME_ZONE = "UTC";

const formatters = new Map<string, Intl.DateTimeFormat>();

function formatter(timeZone: string) {
  let found = formatters.get(timeZone);
  if (!found) {
    found = new Intl.DateTimeFormat("en-US", {
      timeZone,
      hourCycle: "h23",
      year: "numeric",
      month: "numeric",
      day: "numeric",
      hour: "numeric",
      minute: "numeric",
      second: "numeric",
      weekday: "short",
    });
    formatters.set(timeZone, found);
  }
  return found;
}

/** True for a time zone name this runtime knows, such as `Europe/London` or `UTC`. */
export function isValidTimeZone(value: unknown): value is string {
  if (typeof value !== "string" || value.length === 0 || value.length > 64) return false;
  try {
    formatter(value);
    return true;
  } catch {
    return false;
  }
}

/** The stored zone when it is valid, else UTC. */
export function effectiveTimeZone(stored: string | null | undefined) {
  return stored && isValidTimeZone(stored) ? stored : DEFAULT_TIME_ZONE;
}

const WEEKDAYS: Record<string, number> = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };

/** Wall-clock fields of `ms` in `timeZone`. `month` is 1-12, `weekday` 0 = Sunday. */
export function zonedParts(ms: number, timeZone: string) {
  if (timeZone === DEFAULT_TIME_ZONE) {
    const date = new Date(ms);
    return {
      year: date.getUTCFullYear(),
      month: date.getUTCMonth() + 1,
      day: date.getUTCDate(),
      hour: date.getUTCHours(),
      minute: date.getUTCMinutes(),
      second: date.getUTCSeconds(),
      weekday: date.getUTCDay(),
    };
  }
  const parts: Record<string, string> = {};
  for (const part of formatter(timeZone).formatToParts(new Date(ms))) parts[part.type] = part.value;
  return {
    year: Number(parts.year),
    month: Number(parts.month),
    day: Number(parts.day),
    hour: Number(parts.hour) % 24,
    minute: Number(parts.minute),
    second: Number(parts.second),
    weekday: WEEKDAYS[parts.weekday ?? "Sun"] ?? 0,
  };
}

/** How far `timeZone` is ahead of UTC at `ms`, in ms. */
export function timeZoneOffset(ms: number, timeZone: string) {
  const p = zonedParts(ms, timeZone);
  const wall = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
  return wall - Math.floor(ms / 1000) * 1000;
}

/**
 * The instant a wall-clock time happens in `timeZone`. Fields overflow like
 * `Date.UTC` (month 12 is January next year). A time skipped by a clock change
 * lands just after the change; a time that happens twice gives the first.
 */
export function zonedToUtc(timeZone: string, year: number, monthIndex: number, day = 1, hour = 0, minute = 0) {
  const wall = Date.UTC(year, monthIndex, day, hour, minute);
  if (timeZone === DEFAULT_TIME_ZONE) return wall;
  const first = wall - timeZoneOffset(wall, timeZone);
  const second = wall - timeZoneOffset(first, timeZone);
  if (first === second) return first;
  // Around a clock change the two guesses differ: take the earlier one that shows the same wall time.
  const candidates = [first, second].sort((a, b) => a - b);
  for (const candidate of candidates) {
    if (candidate + timeZoneOffset(candidate, timeZone) === wall) return candidate;
  }
  return candidates[1]!;
}

/** `YYYY-MM-DD` of `ms` in `timeZone`. */
export function zonedDate(ms: number, timeZone: string) {
  const p = zonedParts(ms, timeZone);
  return `${String(p.year).padStart(4, "0")}-${String(p.month).padStart(2, "0")}-${String(p.day).padStart(2, "0")}`;
}

/** `2026-11-01 06:00 America/Chicago`. */
export function zonedStamp(ms: number, timeZone: string) {
  const p = zonedParts(ms, timeZone);
  return `${zonedDate(ms, timeZone)} ${String(p.hour).padStart(2, "0")}:${String(p.minute).padStart(2, "0")} ${timeZone}`;
}

/** Zones a picker offers: what the runtime knows, or a short list when it cannot say. */
export function timeZoneNames(): string[] {
  const intl = Intl as unknown as { supportedValuesOf?: (key: string) => string[] };
  let names: string[] = [];
  try {
    names = intl.supportedValuesOf?.("timeZone") ?? [];
  } catch {
    names = [];
  }
  if (names.length === 0) {
    names = [
      "America/New_York",
      "America/Chicago",
      "America/Denver",
      "America/Phoenix",
      "America/Los_Angeles",
      "America/Anchorage",
      "Pacific/Honolulu",
      "America/Toronto",
      "America/Sao_Paulo",
      "Europe/London",
      "Europe/Berlin",
      "Europe/Paris",
      "Asia/Dubai",
      "Asia/Kolkata",
      "Asia/Singapore",
      "Asia/Tokyo",
      "Australia/Sydney",
      "Pacific/Auckland",
    ];
  }
  return [DEFAULT_TIME_ZONE, ...names.filter((name) => name !== DEFAULT_TIME_ZONE && name !== "Etc/UTC")];
}
