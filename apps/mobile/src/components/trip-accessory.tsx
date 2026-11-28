import { useRouter } from "expo-router";
import { useEffect, useState } from "react";
import { Pressable, Text, View } from "react-native";
import { Host } from "@expo/ui";
import { routes } from "~/lib/routes";
import { useTheme } from "~/lib/theme";
import { distanceIn, elapsedMs, useTrips } from "~/lib/trips";
import { Glyph } from "./ui";

const clock = (ms: number) => {
  const total = Math.floor(ms / 1000);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  return h ? `${h}:${String(m).padStart(2, "0")}:${String(total % 60).padStart(2, "0")}` : `${m}:${String(total % 60).padStart(2, "0")}`;
};

/** A running GPS trip, above the tab bar on every tab: distance, time, and its controls. */
export function TripAccessory() {
  const trip = useTrips();
  const theme = useTheme();
  const router = useRouter();
  const [, tick] = useState(0);
  useEffect(() => {
    if (!trip.active) return;
    const timer = setInterval(() => tick((n) => n + 1), 1000);
    return () => clearInterval(timer);
  }, [trip.active]);
  if (!trip.active) return null;
  const paused = trip.phase === "paused";
  const button = (icon: Parameters<typeof Glyph>[0]["name"], label: string, onPress: () => void, tint = theme.tint) => (
    <Pressable accessibilityRole="button" accessibilityLabel={label} hitSlop={8} onPress={onPress} style={{ padding: 6 }}>
      <Host matchContents>
        <Glyph name={icon} color={tint} size={18} />
      </Host>
    </Pressable>
  );
  return (
    <View style={{ flexDirection: "row", alignItems: "center", paddingHorizontal: 14, gap: 8, flex: 1 }}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="GPS trip in progress. Open Mileage."
        style={{ flex: 1, flexDirection: "row", alignItems: "center", gap: 10 }}
        onPress={() => router.push(routes.mileage)}
      >
        <Host matchContents>
          <Glyph name={paused ? "pause" : "car"} color={paused ? theme.warning : theme.tint} size={18} />
        </Host>
        <View>
          <Text style={{ color: theme.text, fontWeight: "600", fontVariant: ["tabular-nums"] }}>{`${distanceIn(trip.unit).toFixed(1)} ${trip.unit}`}</Text>
          <Text style={{ color: theme.secondaryText, fontSize: 12, fontVariant: ["tabular-nums"] }}>
            {paused ? "Paused" : trip.phase === "starting" ? "Finding your location…" : clock(elapsedMs())}
          </Text>
        </View>
      </Pressable>
      {paused ? button("play", "Resume", trip.resume) : button("pause", "Pause", trip.pause)}
      {button("location", "Add stop", () => void trip.addStop())}
      {button("flag", "End trip", () => void trip.stop(), theme.danger)}
    </View>
  );
}
