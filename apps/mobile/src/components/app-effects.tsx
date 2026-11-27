import NetInfo from "@react-native-community/netinfo";
import { api } from "@itam/convex/api";
import { useConvex } from "convex/react";
import { useRouter } from "expo-router";
import { useEffect, useRef } from "react";
import { syncDrafts } from "~/lib/drafts";
import { useSession } from "~/lib/session";
import { listenForTripButtons } from "~/lib/trip-activity";
import { restore, trips, useTrips } from "~/lib/trips";

/** Signed-in background work: GPS trip wiring, offline drafts sync. Renders nothing. */
export function AppEffects() {
  const convex = useConvex();
  const router = useRouter();
  const { has, draftAccount, access } = useSession();
  const trip = useTrips();
  const opened = useRef(false);

  // Trips name places from this company's locations, and pick up where they left off.
  useEffect(() => {
    trips.setPlaceLoader(has("mileage") ? () => convex.query(api.mileage.places, {}).then((r) => r.places) : null);
    void restore();
    const subscription = listenForTripButtons((action) => void trips.perform(action));
    return () => subscription.remove();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [access?.user?.id, has("mileage")]);

  // A trip that just ended opens its form to save.
  useEffect(() => {
    if (trip.phase === "stopped" && !trip.formOpen && !opened.current && has("mileage")) {
      opened.current = true;
      router.push("/trip-form");
    }
    if (trip.phase !== "stopped") opened.current = false;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [trip.phase, trip.formOpen]);

  // Offline trips and time go out when the connection comes back (and at sign-in).
  useEffect(() => {
    if (!draftAccount) return;
    void syncDrafts(convex, draftAccount);
    return NetInfo.addEventListener((state) => {
      if (state.isConnected && state.isInternetReachable !== false) void syncDrafts(convex, draftAccount);
    });
  }, [convex, draftAccount]);

  return null;
}
