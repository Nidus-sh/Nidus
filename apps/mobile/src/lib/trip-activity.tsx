import { Button as ComposeButton, Column as ComposeColumn, Row as ComposeRow, Text as ComposeText } from "@expo/ui/jetpack-compose";
import { Button, HStack, Image, Spacer, Text, VStack } from "@expo/ui/swift-ui";
import { font, foregroundStyle, monospacedDigit } from "@expo/ui/swift-ui/modifiers";
import { requireOptionalNativeModule } from "expo-modules-core";
import type { LiveActivity } from "expo-widgets";
import type { ReactNode } from "react";
import { Platform } from "react-native";

const widgets = requireOptionalNativeModule("ExpoWidgets")
  ? (require("expo-widgets") as typeof import("expo-widgets"))
  : null;

/** Compose buttons in a notification take a `target` (the native side reads it; the types don't list it yet). */
const NotificationButton = ComposeButton as unknown as (props: { target: string; children: ReactNode }) => ReactNode;

/**
 * A running GPS trip outside the app: a Live Activity on iOS (Lock Screen and
 * Dynamic Island) and an ongoing notification on Android, both drawn with
 * Expo UI, with Pause / Add stop / End buttons that reach the tracker.
 */

export type TripActivityProps = {
  phase: string;
  distance: number;
  unit: string;
  timerStart: number;
  pausedAt: number | null;
  stops: number;
  lastStop: string | null;
};

const TripLiveActivity = widgets?.createLiveActivity<TripActivityProps>("TripActivity", (props) => {
  "widget";
  const paused = props.phase === "paused";
  const ended = props.phase === "stopped";
  const distance = `${props.distance.toFixed(1)} ${props.unit}`;
  const status = ended ? "Trip ended. Open Nidus to save it." : paused ? "Paused" : props.lastStop ? `Last stop: ${props.lastStop}` : "Tracking";
  return {
    banner: (
      <VStack alignment="leading" spacing={8}>
        <HStack spacing={8}>
          <Image systemName={paused ? "pause.circle.fill" : ended ? "flag.checkered" : "car.fill"} />
          <Text modifiers={[font({ size: 28, weight: "bold" }), monospacedDigit()]}>{distance}</Text>
          <Spacer />
          <Text modifiers={[foregroundStyle({ type: "hierarchical", style: "secondary" })]}>{`${props.stops} stop${props.stops === 1 ? "" : "s"}`}</Text>
        </HStack>
        <Text modifiers={[foregroundStyle({ type: "hierarchical", style: "secondary" })]}>{status}</Text>
        {ended ? null : (
          <HStack spacing={12}>
            <Button target={paused ? "resume" : "pause"} label={paused ? "Resume" : "Pause"} systemImage={paused ? "play.fill" : "pause.fill"} />
            <Button target="addStop" label="Add stop" systemImage="mappin.and.ellipse" />
            <Button target="end" label="End" systemImage="flag.checkered" />
          </HStack>
        )}
      </VStack>
    ),
    compactLeading: <Image systemName={paused ? "pause.circle.fill" : "car.fill"} />,
    compactTrailing: <Text modifiers={[monospacedDigit()]}>{distance}</Text>,
    minimal: <Image systemName="car.fill" />,
    expandedLeading: <Image systemName={paused ? "pause.circle.fill" : "car.fill"} />,
    expandedCenter: <Text modifiers={[font({ size: 22, weight: "bold" }), monospacedDigit()]}>{distance}</Text>,
    expandedTrailing: <Text>{`${props.stops} stops`}</Text>,
    expandedBottom: ended ? (
      <Text>{status}</Text>
    ) : (
      <HStack spacing={12}>
        <Button target={paused ? "resume" : "pause"} label={paused ? "Resume" : "Pause"} systemImage={paused ? "play.fill" : "pause.fill"} />
        <Button target="addStop" label="Add stop" systemImage="mappin.and.ellipse" />
        <Button target="end" label="End" systemImage="flag.checkered" />
      </HStack>
    ),
  };
});

const TripNotification = widgets?.createCustomNotification<TripActivityProps>("TripNotification", (props) => {
  "widget";
  const paused = props.phase === "paused";
  return {
    collapsed: (
      <ComposeColumn>
        <ComposeText>{`${props.distance.toFixed(1)} ${props.unit} · ${props.stops} stop${props.stops === 1 ? "" : "s"}`}</ComposeText>
        <ComposeText>{paused ? "Paused" : props.lastStop ? `Last stop: ${props.lastStop}` : "Tracking a GPS trip"}</ComposeText>
      </ComposeColumn>
    ),
    expanded: (
      <ComposeColumn>
        <ComposeText>{`${props.distance.toFixed(1)} ${props.unit} · ${props.stops} stop${props.stops === 1 ? "" : "s"}`}</ComposeText>
        <ComposeRow>
          <NotificationButton target={paused ? "resume" : "pause"}>
            <ComposeText>{paused ? "Resume" : "Pause"}</ComposeText>
          </NotificationButton>
          <NotificationButton target="addStop">
            <ComposeText>Add stop</ComposeText>
          </NotificationButton>
          <NotificationButton target="end">
            <ComposeText>End</ComposeText>
          </NotificationButton>
        </ComposeRow>
      </ComposeColumn>
    ),
  };
});

let current: LiveActivity<TripActivityProps> | null = null;
let lastShown = { distance: -1, at: 0, phase: "", stops: -1 };
const NOTIFICATION_ID = "gps-trip";

/** Starts or refreshes the trip's activity. Distance-only changes refresh at most every 0.1 unit or 2 minutes. */
export async function showTripActivity(props: TripActivityProps) {
  const running = props.phase === "starting" || props.phase === "tracking" || props.phase === "paused";
  if (!running) return;
  const significant = props.phase !== lastShown.phase || props.stops !== lastShown.stops;
  if (!significant && props.distance === lastShown.distance && Date.now() - lastShown.at < 120_000) return;
  lastShown = { distance: props.distance, at: Date.now(), phase: props.phase, stops: props.stops };
  try {
    if (Platform.OS === "ios" && TripLiveActivity) {
      if (!current) current = TripLiveActivity.getInstances()[0] ?? TripLiveActivity.start(props, "nidus://mileage");
      else await current.update(props);
    } else if (Platform.OS === "android" && TripNotification) {
      await TripNotification.post(props, { id: NOTIFICATION_ID, ongoing: true, alertOnlyOnce: true });
    }
  } catch {
    // Live Activities off, or notifications not allowed: the trip still counts.
  }
}

/** Ends the activity; with props it shows the ended trip for a while, else it disappears now. */
export async function endTripActivity(props: TripActivityProps | null) {
  lastShown = { distance: -1, at: 0, phase: "", stops: -1 };
  try {
    if (Platform.OS === "ios" && TripLiveActivity) {
      const all = current ? [current] : TripLiveActivity.getInstances();
      current = null;
      for (const activity of all) await activity.end(props ? "default" : "immediate", props ?? undefined);
    } else if (Platform.OS === "android" && TripNotification) {
      await TripNotification.cancelAll();
    }
  } catch {
    // Nothing to end.
  }
}

/** Routes Live Activity / notification button presses to the tracker. Call once at launch. */
export function listenForTripButtons(perform: (action: "pause" | "resume" | "addStop" | "end") => void) {
  if (!widgets) return { remove: () => undefined };
  return widgets.addUserInteractionListener((event) => {
    if (event.target === "pause" || event.target === "resume" || event.target === "addStop" || event.target === "end") perform(event.target);
  });
}
