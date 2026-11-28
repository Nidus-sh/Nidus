import { queueTripShortcut, tripShortcutFrom } from "~/lib/trip-shortcuts";

/** System links that are actions rather than screens (Siri and Shortcuts trip actions). */
export function redirectSystemPath({ path }: { path: string; initial: boolean }) {
  const shortcut = tripShortcutFrom(path);
  if (!shortcut) return path;
  queueTripShortcut(shortcut);
  return "/mileage";
}
