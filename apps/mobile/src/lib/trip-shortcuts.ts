/**
 * Siri, Spotlight, Shortcuts and Action button trip actions (`plugins/trip-shortcuts`).
 * The App Intent opens `nidus://shortcut/trip-start` (or `trip-stop`, `trip-end`);
 * `+native-intent` parks the action here and `AppEffects` runs it once the session is ready.
 */
export type TripShortcut = "start" | "addStop" | "end";

const PATTERN = /shortcut\/trip-(start|stop|end)\b/;

let pending: TripShortcut | null = null;
const listeners = new Set<() => void>();

/** The action a system link asks for, or null when the link is not a trip shortcut. */
export function tripShortcutFrom(path: string): TripShortcut | null {
  const match = PATTERN.exec(path);
  if (!match) return null;
  return match[1] === "start" ? "start" : match[1] === "stop" ? "addStop" : "end";
}

export function queueTripShortcut(action: TripShortcut) {
  pending = action;
  for (const listener of listeners) listener();
}

/** Takes the waiting action, if any. */
export function takeTripShortcut() {
  const action = pending;
  pending = null;
  return action;
}

export function onTripShortcut(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
