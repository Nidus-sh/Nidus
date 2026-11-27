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
export function SignaturePad({ strokes, onChange }: { strokes: Point[][]; onChange: (strokes: Point[][]) => void }) {
  const theme = useTheme();
  const [size, setSize] = useState({ width: 0, height: 0 });
  const [current, setCurrent] = useState<Point[]>([]);
  const currentRef = useRef<Point[]>([]);

  const add = (x: number, y: number) => {
    if (strokes.length >= MAX_STROKES || !size.width || !size.height) return;
    const point = { x: Math.min(Math.max(x / size.width, 0), 1), y: Math.min(Math.max(y / size.height, 0), 1) };
    currentRef.current = [...currentRef.current, point];
    setCurrent(currentRef.current);
  };
  const end = () => {
    const stroke = currentRef.current;
    currentRef.current = [];
    setCurrent([]);
    if (!stroke.length) return;
    onChange([...strokes, resample(stroke.length === 1 ? [stroke[0], stroke[0]] : stroke)]);
  };
  const pan = Gesture.Pan()
    .minDistance(0)
    .onBegin((event) => runOnJS(add)(event.x, event.y))
    .onUpdate((event) => runOnJS(add)(event.x, event.y))
    .onFinalize(() => runOnJS(end)());

  const path = (stroke: Point[]) =>
    stroke.map((p, i) => `${i === 0 ? "M" : "L"}${(p.x * size.width).toFixed(1)} ${(p.y * size.height).toFixed(1)}`).join(" ");

  return (
    <GestureDetector gesture={pan}>
      <View
        accessibilityLabel="Signature drawing area"
        accessibilityHint="Optional. Your typed name is your signature if you skip this."
        onLayout={(event) => setSize({ width: event.nativeEvent.layout.width, height: event.nativeEvent.layout.height })}
        style={{
          width: "100%",
          aspectRatio: RATIO,
          borderRadius: 10,
          borderWidth: 1,
          borderStyle: "dashed",
          borderColor: theme.separator,
          backgroundColor: theme.fill,
          alignItems: "center",
          justifyContent: "center",
        }}
      >
        {!strokes.length && !current.length ? <Text style={{ color: theme.secondaryText }}>Sign here (optional)</Text> : null}
        <Svg style={{ position: "absolute", inset: 0 } as never} width={size.width} height={size.height}>
          {[...strokes, current].filter((s) => s.length).map((stroke, i) => (
            <Path key={i} d={path(stroke)} stroke={theme.text} strokeWidth={2.5} strokeLinecap="round" strokeLinejoin="round" fill="none" />
          ))}
        </Svg>
      </View>
    </GestureDetector>
  );
}
