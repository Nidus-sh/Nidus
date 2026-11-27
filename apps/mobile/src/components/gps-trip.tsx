import { useRouter } from "expo-router";
import { useEffect, useState } from "react";
import { Alert } from "react-native";
import { distanceIn, elapsedMs, useTrips } from "~/lib/trips";
import { useTheme } from "~/lib/theme";
import { ActionRow, NavRow, Note, Section, SectionFooter } from "./ui";

const clock = (ms: number) => {
  const total = Math.floor(ms / 1000);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  return h ? `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}` : `${m}:${String(s).padStart(2, "0")}`;
};

/** Start, follow and end a GPS trip. Used on Mileage and in the trip form. */
export function GpsTripSection({ unit, projectId, onSave }: { unit: "mi" | "km"; projectId?: string | null; onSave?: () => void }) {
  const trip = useTrips();
  const theme = useTheme();
  const router = useRouter();
  const [, tick] = useState(0);
  useEffect(() => {
    if (!trip.active) return;
    const timer = setInterval(() => tick((n) => n + 1), 1000);
    return () => clearInterval(timer);
  }, [trip.active]);
  const distance = `${distanceIn(trip.unit).toFixed(1)} ${trip.unit}`;

  return (
    <Section title="GPS">
      {trip.active ? (
        <>
          <NavRow
            icon={trip.phase === "paused" ? "pause" : "car"}
            iconColor={trip.phase === "paused" ? theme.warning : theme.tint}
            title={distance}
            subtitle={trip.phase === "paused" ? "Paused" : trip.phase === "starting" ? "Finding your location…" : clock(elapsedMs())}
            value={trip.stops.length ? `${trip.stops.length} stop${trip.stops.length === 1 ? "" : "s"}` : undefined}
          />
          {trip.phase === "paused" ? <ActionRow icon="play" label="Resume" onPress={trip.resume} /> : <ActionRow icon="pause" label="Pause" onPress={trip.pause} />}
          <ActionRow icon="location" label="Add stop" disabled={!trip.canAddStop} onPress={() => void trip.addStop()} />
          <ActionRow icon="flag" label="End trip" destructive onPress={() => void trip.stop()} />
        </>
      ) : trip.phase === "stopped" ? (
        <>
          <ActionRow icon="edit" label={`Save the tracked trip (${distance})`} onPress={() => (onSave ? onSave() : router.push({ pathname: "/trip-form" }))} />
          <ActionRow
            label="Discard tracked trip"
            destructive
            onPress={() =>
              Alert.alert("Discard this trip?", "The tracked distance and places are removed from this device.", [
                { text: "Keep it", style: "cancel" },
                { text: "Discard", style: "destructive", onPress: () => void trip.reset() },
              ])
            }
          />
        </>
      ) : (
        <>
          <ActionRow icon="location" label="Start a GPS trip" onPress={() => void trip.startIn(unit, projectId)} />
          {trip.phase === "denied" || trip.phase === "unavailable" ? <Note tone="danger">{trip.error ?? "Location is off for Nidus. Turn it on in Settings to track trips."}</Note> : null}
        </>
      )}
      {!trip.active && trip.phase !== "stopped" ? (
        <SectionFooter>
          <Note>Counts the drive with GPS. It shows on the Lock Screen (and in the Dynamic Island or notification shade), where you can pause, add a stop and end it.</Note>
        </SectionFooter>
      ) : null}
    </Section>
  );
}
