import { useRef, useState } from "react";
import { Text, View } from "react-native";
import { Gesture, GestureDetector } from "react-native-gesture-handler";
import { runOnJS } from "react-native-reanimated";
import Svg, { Path } from "react-native-svg";
import { useTheme } from "~/lib/theme";

export type Point = { x: number; y: number };
const RATIO = 400 / 128;
const MAX_STROKES = 30;
const MAX_POINTS = 80;

/** At most 80 points a stroke, so the saved JSON stays small. */
function resample(points: Point[]) {
  if (points.length <= MAX_POINTS) return points;
  const step = (points.length - 1) / (MAX_POINTS - 1);
  return Array.from({ length: MAX_POINTS }, (_, i) => points[Math.round(i * step)]);
}

/** Strokes as the server's `strokesJson`: `[{points:[{x,y}]}]` in 0–1 coordinates. */
export function strokesJson(strokes: Point[][]) {
  if (!strokes.length) return undefined;
  const round = (v: number) => Math.round(v * 10_000) / 10_000;
  return JSON.stringify(strokes.slice(0, MAX_STROKES).map((stroke) => ({ points: stroke.map((p) => ({ x: round(p.x), y: round(p.y) })) })));
}

/** A drawing area for an optional handwritten signature. */
export function SignaturePad({
  strokes,
  onChange,
  onDrawingChange,
}: {
  strokes: Point[][];
  onChange: (strokes: Point[][]) => void;
  onDrawingChange?: (drawing: boolean) => void;
}) {
  const theme = useTheme();
  const [size, setSize] = useState({ width: 0, height: 0 });
  const [current, setCurrent] = useState<Point[]>([]);
  const currentRef = useRef<Point[]>([]);

  const begin = (x: number, y: number) => {
    onDrawingChange?.(true);
    add(x, y);
  };
  const add = (x: number, y: number) => {
    if (strokes.length >= MAX_STROKES || !size.width || !size.height) return;
    const point = { x: Math.min(Math.max(x / size.width, 0), 1), y: Math.min(Math.max(y / size.height, 0), 1) };
    currentRef.current = [...currentRef.current, point];
    setCurrent(currentRef.current);
  };
  const end = () => {
    onDrawingChange?.(false);
    const stroke = currentRef.current;
    currentRef.current = [];
    setCurrent([]);
    if (!stroke.length) return;
    onChange([...strokes, resample(stroke.length === 1 ? [stroke[0], stroke[0]] : stroke)]);
  };
  const pan = Gesture.Pan()
    .minDistance(0)
    .shouldCancelWhenOutside(false)
    .onBegin((event) => runOnJS(begin)(event.x, event.y))
    .onUpdate((event) => runOnJS(add)(event.x, event.y))
    .onFinalize(() => runOnJS(end)());

  const path = (stroke: Point[]) =>
    stroke.map((p, i) => `${i === 0 ? "M" : "L"}${(p.x * size.width).toFixed(1)} ${(p.y * size.height).toFixed(1)}`).join(" ");

  const empty = !strokes.length && !current.length;
  return (
    <GestureDetector gesture={pan}>
      <View
        accessibilityLabel="Signature drawing area"
        accessibilityHint="Optional. Your typed name is your signature if you skip this."
        onLayout={(event) => setSize({ width: event.nativeEvent.layout.width, height: event.nativeEvent.layout.height })}
        style={{
          alignSelf: "stretch",
          width: "100%",
          // The server and the PDF draw signatures at 400 × 128, so the pad keeps that shape.
          aspectRatio: RATIO,
          borderRadius: 16,
          backgroundColor: theme.dark ? "#2c2c2e" : "#f2f2f7",
          overflow: "hidden",
        }}
      >
        {/* A signing line, like on paper. */}
        <View
          pointerEvents="none"
          style={{ position: "absolute", left: 20, right: 20, bottom: "24%", flexDirection: "row", alignItems: "flex-end", gap: 8 }}
        >
          <Text style={{ color: theme.secondaryText, fontSize: 20, lineHeight: 22 }}>×</Text>
          <View style={{ flex: 1, height: 1, backgroundColor: theme.separator, marginBottom: 4 }} />
        </View>
        {empty ? (
          <Text pointerEvents="none" style={{ position: "absolute", top: 14, left: 20, color: theme.tertiaryText, fontSize: 15 }}>
            Sign with your finger (optional)
          </Text>
        ) : null}
        <Svg style={{ position: "absolute", top: 0, left: 0 }} width={size.width} height={size.height}>
          {[...strokes, current].filter((s) => s.length).map((stroke, i) => (
            <Path key={i} d={path(stroke)} stroke={theme.text} strokeWidth={2.5} strokeLinecap="round" strokeLinejoin="round" fill="none" />
          ))}
        </Svg>
      </View>
    </GestureDetector>
  );
}
