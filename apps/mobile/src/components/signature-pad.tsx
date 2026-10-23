import { useRef, useState } from "react";
import { PanResponder, Pressable, StyleSheet, Text, View } from "react-native";

type Point = { x: number; y: number };
type Stroke = { points: Point[] };

export function SignaturePad({ onChange }: { onChange: (strokesJson: string) => void }) {
  const strokes = useRef<Stroke[]>([]);
  const current = useRef<Point[]>([]);
  const layout = useRef({ width: 1, height: 1 });
  const [tick, setTick] = useState(0);

  function point(locationX: number, locationY: number): Point {
    const x = layout.current.width === 0 ? 0 : locationX / layout.current.width;
    const y = layout.current.height === 0 ? 0 : locationY / layout.current.height;
    return {
      x: Math.min(1, Math.max(0, Number(x.toFixed(4)))),
      y: Math.min(1, Math.max(0, Number(y.toFixed(4)))),
    };
  }

  const responder = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: () => true,
      onPanResponderGrant: (event) => {
        current.current = [point(event.nativeEvent.locationX, event.nativeEvent.locationY)];
        setTick((value) => value + 1);
      },
      onPanResponderMove: (event) => {
        current.current.push(point(event.nativeEvent.locationX, event.nativeEvent.locationY));
        setTick((value) => value + 1);
      },
      onPanResponderRelease: (event) => {
        current.current.push(point(event.nativeEvent.locationX, event.nativeEvent.locationY));
        if (current.current.length >= 2) {
          strokes.current.push({ points: current.current });
        }
        current.current = [];
        onChange(strokes.current.length === 0 ? "" : JSON.stringify(strokes.current));
        setTick((value) => value + 1);
      },
    }),
  ).current;

  const drawn = [...strokes.current, { points: current.current }];

  return (
    <View style={styles.wrap}>
      <View
        style={styles.pad}
        onLayout={(event) => {
          layout.current = {
            width: event.nativeEvent.layout.width,
            height: event.nativeEvent.layout.height,
          };
        }}
        {...responder.panHandlers}
      >
        {drawn.flatMap((stroke, strokeIndex) =>
          stroke.points.map((item, pointIndex) => (
            <View
              key={`${tick}-${strokeIndex}-${pointIndex}`}
              style={[
                styles.dot,
                { left: `${item.x * 100}%`, top: `${item.y * 100}%` },
              ]}
            />
          )),
        )}
      </View>
      <Pressable
        onPress={() => {
          strokes.current = [];
          current.current = [];
          onChange("");
          setTick((value) => value + 1);
        }}
      >
        <Text style={styles.clear}>Clear signature</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: 8 },
  pad: {
    backgroundColor: "#ffffff",
    borderColor: "#d5e3df",
    borderRadius: 12,
    borderWidth: 1,
    height: 140,
    overflow: "hidden",
    position: "relative",
  },
  dot: {
    backgroundColor: "#143531",
    borderRadius: 2,
    height: 4,
    marginLeft: -2,
    marginTop: -2,
    position: "absolute",
    width: 4,
  },
  clear: { color: "#0f6e66", fontSize: 15 },
});
