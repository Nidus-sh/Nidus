import {
  Button as ComposeButton,
  Column as ComposeColumn,
  Row as ComposeRow,
  Text as ComposeText,
} from "@expo/ui/jetpack-compose";
import {
  Button,
  HStack,
  Image,
  Label,
  Spacer,
  Text,
  VStack,
} from "@expo/ui/swift-ui";
import {
  activityBackgroundTint,
  buttonStyle,
  disabled,
  font,
  foregroundStyle,
  frame,
  labelStyle,
  lineLimit,
  monospacedDigit,
  padding,
  preferredColorScheme,
  tint,
} from "@expo/ui/swift-ui/modifiers";
import { requireOptionalNativeModule } from "expo-modules-core";
import type { LiveActivity } from "expo-widgets";
import type { ReactNode } from "react";
import { Platform } from "react-native";

const widgets = requireOptionalNativeModule("ExpoWidgets")
  ? (require("expo-widgets") as typeof import("expo-widgets"))
  : null;

/** Compose buttons in a notification take a `target` (the native side reads it; the types don't list it yet). */
const NotificationButton = ComposeButton as unknown as (props: {
  target: string;
  children: ReactNode;
}) => ReactNode;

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
  /** The company's brand tint, made readable on light and on dark (filled in by `showTripActivity`). */
  tintLight?: string;
  tintDark?: string;
};

/** The app's current brand tint for each appearance; `ThemeProvider` keeps it up to date. */
let brandTint = { light: "#143531", dark: "#7fb5ad" };

export function setTripBrandTint(light: string, dark: string) {
  brandTint = { light, dark };
}

function withBrand(props: TripActivityProps): TripActivityProps {
  return { ...props, tintLight: brandTint.light, tintDark: brandTint.dark };
}

const TripLiveActivity =
  Platform.OS === "ios"
    ? widgets?.createLiveActivity<TripActivityProps>(
  "TripActivity",
  (props) => {
    "widget";
    // Drawn like the Swift app's `TripLiveActivity`: status and driving time, the distance in
    // large type, the last stop, then full-width Pause / Stop / End buttons.
    const paused = props.phase === "paused";
    const ended = props.phase === "stopped";
    const status = ended ? "Trip ended" : paused ? "Paused" : "Tracking trip";
    const symbol = ended
      ? "flag.checkered"
      : paused
        ? "pause.circle.fill"
        : "car.fill";
    const distance = `${props.distance.toFixed(1)} ${props.unit}`;
    const stopCount = props.stops === 1 ? "1 stop" : `${props.stops} stops`;
    const lastStop =
      props.stops > 0
        ? props.lastStop
          ? `${stopCount} · last: ${props.lastStop}`
          : stopCount
        : null;
    const start = new Date(props.timerStart);
    const timer = props.pausedAt ? (
      <Text
        timerInterval={{
          lower: start,
          upper: new Date(Math.max(props.timerStart, props.pausedAt)),
        }}
        pauseTime={new Date(props.pausedAt)}
        countsDown={false}
        modifiers={[
          font({ textStyle: "subheadline" }),
          monospacedDigit(),
          foregroundStyle({ type: "hierarchical", style: "secondary" }),
        ]}
      />
    ) : (
      <Text
        timerInterval={{ lower: start, upper: new Date(8_640_000_000_000) }}
        countsDown={false}
        modifiers={[
          font({ textStyle: "subheadline" }),
          monospacedDigit(),
          foregroundStyle({ type: "hierarchical", style: "secondary" }),
        ]}
      />
    );
    // The card is always dark (the lock screen draws it on black whatever `environment` says),
  // so use the brand tint made readable on dark, like the Dynamic Island.
  const brand = props.tintDark ?? "blue";
  const islandBrand = brand;
  const wide = frame({ maxWidth: 10_000 });
    const buttons = (color: string) =>
      ended ? null : (
        <HStack
          spacing={8}
          modifiers={[
            buttonStyle("bordered"),
            labelStyle("titleAndIcon"),
            font({ textStyle: "caption", weight: "semibold" }),
            tint(color),
          ]}
        >
          <Button target={paused ? "resume" : "pause"}>
            <Label
              title={paused ? "Resume" : "Pause"}
              systemImage={paused ? "play.fill" : "pause.fill"}
              modifiers={[wide]}
            />
          </Button>
          <Button
            target="addStop"
            modifiers={props.stops >= 10 ? [disabled(true)] : []}
          >
            <Label
              title="Stop"
              systemImage="mappin.and.ellipse"
              modifiers={[wide]}
            />
          </Button>
          <Button target="end" modifiers={[tint("red")]}>
            <Label
              title="End"
              systemImage="flag.checkered"
              modifiers={[wide]}
            />
          </Button>
        </HStack>
      );
    return {
      banner: (
        <VStack
          alignment="leading"
          spacing={10}
          modifiers={[padding({ all: 16 }), activityBackgroundTint("black"), preferredColorScheme("dark")]}
        >
          <HStack alignment="firstTextBaseline">
            <Label
              title={status}
              systemImage={symbol}
              modifiers={[
                font({ textStyle: "subheadline", weight: "semibold" }),
                foregroundStyle(brand),
              ]}
            />
            <Spacer />
            {timer}
          </HStack>
          <Text
            modifiers={[
              font({ textStyle: "largeTitle", weight: "semibold" }),
              monospacedDigit(),
            ]}
          >
            {distance}
          </Text>
          {lastStop ? (
            <Text
              modifiers={[
                font({ textStyle: "caption" }),
                foregroundStyle({ type: "hierarchical", style: "secondary" }),
                lineLimit(1),
              ]}
            >
              {lastStop}
            </Text>
          ) : null}
          {ended ? (
            <Text
              modifiers={[
                font({ textStyle: "caption" }),
                foregroundStyle({ type: "hierarchical", style: "secondary" }),
              ]}
            >
              Open Nidus to save the trip.
            </Text>
          ) : (
            buttons(brand)
          )}
        </VStack>
      ),
      compactLeading: <Image systemName={symbol} color={islandBrand} />,
      compactTrailing: (
        <Text modifiers={[font({ textStyle: "caption" }), monospacedDigit()]}>
          {props.distance.toFixed(1)}
        </Text>
      ),
      minimal: <Image systemName={symbol} color={islandBrand} />,
      expandedLeading: (
        <Label
          title={status}
          systemImage={symbol}
          modifiers={[
            font({ textStyle: "caption", weight: "semibold" }),
            foregroundStyle(islandBrand),
            padding({ leading: 4 }),
          ]}
        />
      ),
      expandedTrailing: (
        <VStack modifiers={[padding({ trailing: 4 })]}>{timer}</VStack>
      ),
      expandedCenter: (
        <Text
          modifiers={[
            font({ textStyle: "title2", weight: "semibold" }),
            monospacedDigit(),
          ]}
        >
          {distance}
        </Text>
      ),
      expandedBottom: (
        <VStack spacing={8}>
          {lastStop ? (
            <Text
              modifiers={[
                font({ textStyle: "caption" }),
                foregroundStyle({ type: "hierarchical", style: "secondary" }),
                lineLimit(1),
              ]}
            >
              {lastStop}
            </Text>
          ) : null}
          {buttons(islandBrand)}
        </VStack>
      ),
    };
  },
)
    : null;

const TripNotification =
  Platform.OS === "android"
    ? widgets?.createCustomNotification<TripActivityProps>(
  "TripNotification",
  (props) => {
    "widget";
    const paused = props.phase === "paused";
    return {
      collapsed: (
        <ComposeColumn>
          <ComposeText>{`${props.distance.toFixed(1)} ${props.unit} · ${props.stops} stop${props.stops === 1 ? "" : "s"}`}</ComposeText>
          <ComposeText>
            {paused
              ? "Paused"
              : props.lastStop
                ? `Last stop: ${props.lastStop}`
                : "Tracking a GPS trip"}
          </ComposeText>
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
  },
)
    : null;

let current: LiveActivity<TripActivityProps> | null = null;
let lastShown = { distance: -1, at: 0, phase: "", stops: -1 };
const NOTIFICATION_ID = "gps-trip";

/** Starts or refreshes the trip's activity. Distance-only changes refresh at most every 0.1 unit or 2 minutes. */
export async function showTripActivity(props: TripActivityProps) {
  const running =
    props.phase === "starting" ||
    props.phase === "tracking" ||
    props.phase === "paused";
  if (!running) return;
  const significant =
    props.phase !== lastShown.phase || props.stops !== lastShown.stops;
  if (
    !significant &&
    props.distance === lastShown.distance &&
    Date.now() - lastShown.at < 120_000
  )
    return;
  lastShown = {
    distance: props.distance,
    at: Date.now(),
    phase: props.phase,
    stops: props.stops,
  };
  try {
    if (Platform.OS === "ios" && TripLiveActivity) {
      if (!current)
        current =
          TripLiveActivity.getInstances()[0] ??
          TripLiveActivity.start(withBrand(props), "nidus://mileage");
      else await current.update(withBrand(props));
    } else if (Platform.OS === "android" && TripNotification) {
      await TripNotification.post(props, {
        id: NOTIFICATION_ID,
        ongoing: true,
        alertOnlyOnce: true,
      });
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
      for (const activity of all)
        await activity.end(
          props ? "default" : "immediate",
          props ? withBrand(props) : undefined,
        );
    } else if (Platform.OS === "android" && TripNotification) {
      await TripNotification.cancelAll();
    }
  } catch {
    // Nothing to end.
  }
}

/** Routes Live Activity / notification button presses to the tracker. Call once at launch. */
export function listenForTripButtons(
  perform: (action: "pause" | "resume" | "addStop" | "end") => void,
) {
  if (!widgets) return { remove: () => undefined };
  return widgets.addUserInteractionListener((event) => {
    if (
      event.target === "pause" ||
      event.target === "resume" ||
      event.target === "addStop" ||
      event.target === "end"
    )
      perform(event.target);
  });
}
