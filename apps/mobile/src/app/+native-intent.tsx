import { isSsoCallbackPath } from "~/lib/safety";
import { queueTripShortcut, tripShortcutFrom } from "~/lib/trip-shortcuts";

/** System links that are actions rather than screens (Siri/Shortcuts trip actions, Microsoft sign-in return). */
export function redirectSystemPath({ path }: { path: string; initial: boolean }) {
  if (isSsoCallbackPath(path)) return "/sign-in";
  const shortcut = tripShortcutFrom(path);
  if (!shortcut) return path;
  queueTripShortcut(shortcut);
  return "/mileage";
}
