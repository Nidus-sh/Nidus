import AsyncStorage from "@react-native-async-storage/async-storage";
import * as Location from "expo-location";
import * as TaskManager from "expo-task-manager";
import { useSyncExternalStore } from "react";
import { Platform } from "react-native";
import { boundCache } from "./safety";
import { endTripActivity, showTripActivity } from "./trip-activity";

/**
 * GPS trips (#96): one app-wide tracker. Location updates come from a
 * background task (iOS background location, Android foreground service), so a
 * trip keeps counting with the screen locked. The trip is saved on the device
 * as it goes and survives the app being closed; when it ends, the trip form
 * opens to save it.
 */

export const USE_COMPANY_LOCATIONS_KEY = "nidus.trips.useCompanyLocations";
const SNAPSHOT_KEY = "nidus.trips.active";
const COORDINATES_KEY = "nidus.trips.placeCoordinates";
const TASK = "nidus-gps-trip";
/** About 200 ft: a stop this close to a company location uses that location. */
const NEARBY_METERS = 61;
export const MAX_STOPS = 10;
/** Geocoded company addresses kept on the device. */
const MAX_CACHED_PLACES = 200;

export type Phase = "idle" | "starting" | "tracking" | "paused" | "stopped" | "denied" | "unavailable";
export type PlaceDraft = { name: string; address?: string | null; locationId?: string | null };
export type TripPoint = { id: string; latitude: number; longitude: number; at: number; place?: PlaceDraft };
export type TripPlace = { id: string; name: string; path: string; address: string | null };

type State = {
  phase: Phase;
  error: string | null;
  meters: number;
  startedAt: number | null;
  endedAt: number | null;
  pausedAt: number | null;
  pausedTotal: number;
  unit: "mi" | "km";
  projectId: string | null;
  origin: TripPoint | null;
  stops: TripPoint[];
  destination: TripPoint | null;
  last: TripPoint | null;
  /** The ended trip's form is open (so it isn't opened twice). */
  formOpen: boolean;
};

const IDLE: State = {
  phase: "idle",
  error: null,
  meters: 0,
  startedAt: null,
  endedAt: null,
  pausedAt: null,
  pausedTotal: 0,
  unit: "mi",
  projectId: null,
  origin: null,
  stops: [],
  destination: null,
  last: null,
  formOpen: false,
};

let state: State = IDLE;
let anchor: { latitude: number; longitude: number; at: number } | null = null;
let savedAt = 0;
let places: TripPlace[] | null = null;
/** Set by the signed-in app: loads the company's locations for snapping stops. */
let loadPlaces: (() => Promise<TripPlace[]>) | null = null;
const listeners = new Set<() => void>();

function set(patch: Partial<State>, persist = true) {
  state = { ...state, ...patch };
  for (const listener of listeners) listener();
  void showTripActivity(activityProps());
  if (persist) void save();
}

const running = () => state.phase === "starting" || state.phase === "tracking" || state.phase === "paused";
const pointId = () => Math.random().toString(36).slice(2, 10);

export function distanceIn(unit: "mi" | "km", meters = state.meters) {
  return unit === "km" ? meters / 1000 : meters / 1609.344;
}

export function elapsedMs(at = Date.now(), s: State = state) {
  if (!s.startedAt) return 0;
  const end = s.endedAt ?? s.pausedAt ?? at;
  return Math.max(0, end - s.startedAt - s.pausedTotal);
}

function activityProps() {
  return {
    phase: state.phase,
    distance: Math.floor(distanceIn(state.unit) * 10) / 10,
    unit: state.unit,
    timerStart: (state.startedAt ?? Date.now()) + state.pausedTotal,
    pausedAt: state.phase === "stopped" ? state.endedAt : state.pausedAt,
    stops: state.stops.length,
    lastStop: state.stops.at(-1)?.place?.name ?? null,
  };
}

/** Great-circle distance in meters. */
function metersBetween(a: { latitude: number; longitude: number }, b: { latitude: number; longitude: number }) {
  const rad = Math.PI / 180;
  const dLat = (b.latitude - a.latitude) * rad;
  const dLon = (b.longitude - a.longitude) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.latitude * rad) * Math.cos(b.latitude * rad) * Math.sin(dLon / 2) ** 2;
  return 2 * 6_371_000 * Math.asin(Math.sqrt(h));
}

/** One location fix from the background task. Same filters as the Swift tracker. */
function add(location: Location.LocationObject) {
  const accuracy = location.coords.accuracy ?? 999;
  if (accuracy < 0 || accuracy > 65 || !running()) return;
  const point: TripPoint = { id: pointId(), latitude: location.coords.latitude, longitude: location.coords.longitude, at: location.timestamp };
  const patch: Partial<State> = { last: point };
  if (!state.origin) {
    patch.origin = point;
    void resolvePlace(point).then((place) => state.origin?.id === point.id && set({ origin: { ...point, place } }));
  }
  if (state.phase === "paused") return set(patch, false);
  if (state.phase === "starting") patch.phase = "tracking";
  if (!anchor) {
    anchor = point;
    return set(patch, false);
  }
  const step = metersBetween(anchor, point);
  const seconds = (point.at - anchor.at) / 1000;
  // Faster than 90 m/s is a bad fix; shorter than the noise isn't movement.
  if (seconds > 0 && step / seconds > 90) return set(patch, false);
  if (step < Math.max(10, accuracy / 2)) return set(patch, false);
  patch.meters = state.meters + step;
  anchor = point;
  set(patch, Date.now() - savedAt > 15_000);
}

TaskManager.defineTask<{ locations: Location.LocationObject[] }>(TASK, async ({ data, error }) => {
  if (error) return;
  if (state.phase === "idle") await restore();
  for (const location of data?.locations ?? []) add(location);
});

/** True while the trip that asked for updates is still the one starting or tracking (not stopped or reset meanwhile). */
const stillRunning = (startedAt: number | null) => running() && state.startedAt === startedAt;

async function beginUpdates() {
  const startedAt = state.startedAt;
  const foreground = await Location.requestForegroundPermissionsAsync();
  if (!foreground.granted) {
    // A failure only marks the trip that asked; one stopped meanwhile keeps its distance and stays saveable.
    if (stillRunning(startedAt)) set({ phase: "denied", error: "Allow location for Nidus in Settings to track a trip." });
    return false;
  }
  // Background ("Always" on iOS) keeps counting with the screen off; without it the trip still counts while Nidus is open.
  await Location.requestBackgroundPermissionsAsync().catch(() => undefined);
  try {
    await Location.startLocationUpdatesAsync(TASK, {
      accuracy: Location.Accuracy.BestForNavigation,
      activityType: Location.ActivityType.AutomotiveNavigation,
      distanceInterval: 10,
      pausesUpdatesAutomatically: false,
      showsBackgroundLocationIndicator: true,
      foregroundService: {
        notificationTitle: "Tracking a GPS trip",
        notificationBody: "Nidus is counting the distance. Open Nidus to pause, add a stop or end the trip.",
        killServiceOnDestroy: false,
      },
    });
    // Stopped (or reset) while the updates were starting: turn them back off.
    if (!stillRunning(startedAt)) {
      await endUpdates();
      return false;
    }
    return true;
  } catch (caught) {
    if (stillRunning(startedAt)) set({ phase: "unavailable", error: caught instanceof Error ? caught.message : String(caught) });
    return false;
  }
}

async function endUpdates() {
  if (await Location.hasStartedLocationUpdatesAsync(TASK).catch(() => false)) {
    await Location.stopLocationUpdatesAsync(TASK).catch(() => undefined);
  }
}

async function currentPoint(): Promise<TripPoint | null> {
  if (state.last && Date.now() - state.last.at < 60_000) return { ...state.last, id: pointId() };
  try {
    const fix = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High });
    return { id: pointId(), latitude: fix.coords.latitude, longitude: fix.coords.longitude, at: fix.timestamp };
  } catch {
    return state.last ? { ...state.last, id: pointId() } : null;
  }
}

// Places: a company location nearby, else the street address, else coordinates.

async function coordinates(): Promise<Record<string, [number, number]>> {
  try {
    return JSON.parse((await AsyncStorage.getItem(COORDINATES_KEY)) ?? "{}");
  } catch {
    return {};
  }
}

async function companyPlace(point: TripPoint) {
  if ((await AsyncStorage.getItem(USE_COMPANY_LOCATIONS_KEY)) === "false") return null;
  if (!places && loadPlaces) places = await loadPlaces().catch(() => []);
  const cache = await coordinates();
  let best: { place: TripPlace; meters: number } | null = null;
  let lookups = 0;
  for (const place of places ?? []) {
    const address = place.address?.trim();
    if (!address) continue;
    const key = address.toLowerCase();
    let spot = cache[key];
    if (!spot && lookups < 25) {
      lookups += 1;
      const found = await Location.geocodeAsync(address).catch(() => []);
      if (found[0]) {
        spot = [found[0].latitude, found[0].longitude];
        cache[key] = spot;
      }
    }
    if (!spot) continue;
    const meters = metersBetween(point, { latitude: spot[0], longitude: spot[1] });
    if (meters <= NEARBY_METERS && meters < (best?.meters ?? Number.POSITIVE_INFINITY)) best = { place, meters };
  }
  // Only found addresses are cached (a failed lookup is tried again), and the cache stays bounded.
  await AsyncStorage.setItem(COORDINATES_KEY, JSON.stringify(boundCache(cache, MAX_CACHED_PLACES))).catch(() => undefined);
  return best?.place ?? null;
}

export async function resolvePlace(point: { latitude: number; longitude: number }): Promise<PlaceDraft> {
  const company = await companyPlace(point as TripPoint);
  if (company) return { name: company.name, address: company.address, locationId: company.id };
  const [found] = await Location.reverseGeocodeAsync(point).catch(() => []);
  if (found) {
    const street = [found.streetNumber, found.street].filter(Boolean).join(" ");
    const name = [street || found.name, found.city].filter(Boolean).join(", ");
    if (name) return { name };
  }
  return { name: `${point.latitude.toFixed(5)}, ${point.longitude.toFixed(5)}` };
}

// Actions.

export const trips = {
  async start(unit: "mi" | "km", projectId?: string | null) {
    if (running()) return;
    await reset();
    anchor = null;
    set({ ...IDLE, phase: "starting", startedAt: Date.now(), unit, projectId: projectId ?? null });
    if (!(await beginUpdates())) return;
    // Look up company addresses ahead of the first stop.
    if (loadPlaces) void loadPlaces().then((rows) => (places = rows)).catch(() => undefined);
  },
  pause() {
    if (state.phase !== "starting" && state.phase !== "tracking") return;
    set({ phase: "paused", pausedAt: Date.now() });
  },
  resume() {
    if (state.phase !== "paused" || !state.pausedAt) return;
    anchor = null;
    set({ phase: state.last ? "tracking" : "starting", pausedTotal: state.pausedTotal + (Date.now() - state.pausedAt), pausedAt: null });
  },
  async addStop() {
    if (!running() || state.stops.length >= MAX_STOPS) return;
    const point = await currentPoint();
    if (!point) return;
    set({ stops: [...state.stops, point] });
    const place = await resolvePlace(point);
    set({ stops: state.stops.map((stop) => (stop.id === point.id ? { ...stop, place } : stop)) });
  },
  async stop() {
    if (!running()) return;
    const endedAt = state.pausedAt ?? Date.now();
    const last = state.last ? { ...state.last, id: pointId() } : null;
    set({ phase: "stopped", endedAt, pausedAt: null, destination: last });
    await endUpdates();
    void endTripActivity(activityProps());
    if (last) {
      const place = await resolvePlace(last);
      if (state.destination?.id === last.id) set({ destination: { ...last, place } });
    }
  },
  /** Forgets the trip (after it was saved or discarded). */
  reset,
  /** Sign-out: forgets the trip, the company's places and their cached coordinates. */
  async clearForSignOut() {
    await reset();
    places = null;
    loadPlaces = null;
    await AsyncStorage.removeItem(COORDINATES_KEY).catch(() => undefined);
  },
  setFormOpen(open: boolean) {
    set({ formOpen: open }, false);
  },
  setPlaceLoader(loader: (() => Promise<TripPlace[]>) | null) {
    loadPlaces = loader;
    places = null;
  },
  /** A Live Activity or notification button. */
  async perform(action: "pause" | "resume" | "addStop" | "end") {
    if (action === "pause") trips.pause();
    else if (action === "resume") trips.resume();
    else if (action === "addStop") await trips.addStop();
    else if (running()) await trips.stop();
    else void endTripActivity(null);
  },
};

async function reset() {
  await endUpdates();
  void endTripActivity(null);
  anchor = null;
  state = IDLE;
  for (const listener of listeners) listener();
  await AsyncStorage.removeItem(SNAPSHOT_KEY).catch(() => undefined);
}

async function save() {
  if (!running() && state.phase !== "stopped") return;
  savedAt = Date.now();
  await AsyncStorage.setItem(SNAPSHOT_KEY, JSON.stringify({ ...state, formOpen: false })).catch(() => undefined);
}

/** Picks a trip back up after the app was closed (or the system stopped it) mid-trip. */
export async function restore() {
  if (state.phase !== "idle") return;
  const raw = await AsyncStorage.getItem(SNAPSHOT_KEY).catch(() => null);
  if (!raw) return;
  try {
    const saved = JSON.parse(raw) as State;
    if (saved.phase === "stopped") {
      state = { ...saved, formOpen: false };
    } else if (saved.phase === "starting" || saved.phase === "tracking" || saved.phase === "paused") {
      state = { ...saved, phase: saved.phase === "paused" ? "paused" : saved.last ? "tracking" : "starting", formOpen: false };
      anchor = state.phase === "tracking" ? state.last : null;
      if (!(await Location.hasStartedLocationUpdatesAsync(TASK).catch(() => false))) await beginUpdates();
    } else {
      await AsyncStorage.removeItem(SNAPSHOT_KEY);
      return;
    }
    for (const listener of listeners) listener();
    void showTripActivity(activityProps());
  } catch {
    await AsyncStorage.removeItem(SNAPSHOT_KEY).catch(() => undefined);
  }
}

export function subscribeTrips(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** The trip as React state, plus the actions. */
export function useTrips() {
  const snapshot = useSyncExternalStore(subscribeTrips, () => state);
  const active = snapshot.phase === "starting" || snapshot.phase === "tracking" || snapshot.phase === "paused";
  return {
    ...snapshot,
    active,
    canAddStop: active && snapshot.stops.length < MAX_STOPS,
    start: (projectId?: string) => trips.start(snapshot.unit, projectId),
    startIn: trips.start,
    pause: trips.pause,
    resume: trips.resume,
    addStop: trips.addStop,
    stop: trips.stop,
    reset: trips.reset,
    setFormOpen: trips.setFormOpen,
  };
}

export const isAndroid = Platform.OS === "android";
