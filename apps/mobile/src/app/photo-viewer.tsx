import { api } from "@itam/convex/api";
import type { Id } from "@itam/convex/dataModel";
import { Image } from "expo-image";
import { useLocalSearchParams, useRouter } from "expo-router";
import { SymbolView } from "expo-symbols";
import { useCallback, useState } from "react";
import { FlatList, Pressable, StyleSheet, Text, useWindowDimensions, View } from "react-native";
import { Gesture, GestureDetector } from "react-native-gesture-handler";
import Animated, { runOnJS, useAnimatedStyle, useSharedValue, withTiming } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useLive } from "~/lib/data";

export { RouteError as ErrorBoundary } from "~/components/ui";

const MAX_SCALE = 4;
const DOUBLE_TAP_SCALE = 2.5;

/** Full-screen photos of one asset: swipe between them, pinch or double-tap to zoom. */
export default function PhotoViewerScreen() {
  const { assetId, index } = useLocalSearchParams<{ assetId: string; index?: string }>();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const attachments = useLive(api.attachments.listForOwner, { ownerTable: "assets", assetId: assetId as Id<"assets"> });
  const photos = (attachments.data?.attachments ?? []).filter((item) => item.kind === "photo" && item.url);
  const start = Math.min(Math.max(Number(index) || 0, 0), Math.max(photos.length - 1, 0));
  const [page, setPage] = useState(start);
  const [zoomed, setZoomed] = useState(false);

  const close = () => (router.canGoBack() ? router.back() : router.replace("/"));

  return (
    <View style={styles.screen}>
      {photos.length > 0 ? (
        <FlatList
          data={photos}
          keyExtractor={(photo) => photo.id}
          horizontal
          pagingEnabled
          scrollEnabled={!zoomed}
          showsHorizontalScrollIndicator={false}
          initialScrollIndex={start}
          getItemLayout={(_, i) => ({ length: width, offset: width * i, index: i })}
          onMomentumScrollEnd={(event) => setPage(Math.round(event.nativeEvent.contentOffset.x / width))}
          renderItem={({ item }) => <ZoomableImage uri={item.url!} width={width} height={height} onZoomChange={setZoomed} />}
        />
      ) : null}

      <View style={[styles.bar, { top: insets.top + 8 }]} pointerEvents="box-none">
        <Pressable onPress={close} accessibilityRole="button" accessibilityLabel="Close" hitSlop={12} style={styles.close}>
          <SymbolView name="xmark" tintColor="#fff" size={17} weight="semibold" fallback={<Text style={styles.closeText}>✕</Text>} />
        </Pressable>
        {photos.length > 1 ? (
          <View style={styles.counter}>
            <Text style={styles.counterText}>
              {page + 1} of {photos.length}
            </Text>
          </View>
        ) : null}
      </View>
    </View>
  );
}

function ZoomableImage({
  uri,
  width,
  height,
  onZoomChange,
}: {
  uri: string;
  width: number;
  height: number;
  onZoomChange: (zoomed: boolean) => void;
}) {
  const scale = useSharedValue(1);
  const savedScale = useSharedValue(1);
  const x = useSharedValue(0);
  const y = useSharedValue(0);
  const savedX = useSharedValue(0);
  const savedY = useSharedValue(0);

  const report = useCallback((value: number) => onZoomChange(value > 1.01), [onZoomChange]);

  const clampX = (value: number, s: number) => {
    "worklet";
    const limit = (width * (s - 1)) / 2;
    return Math.min(Math.max(value, -limit), limit);
  };
  const clampY = (value: number, s: number) => {
    "worklet";
    const limit = (height * (s - 1)) / 2;
    return Math.min(Math.max(value, -limit), limit);
  };
  const reset = () => {
    "worklet";
    scale.value = withTiming(1);
    savedScale.value = 1;
    x.value = withTiming(0);
    y.value = withTiming(0);
    savedX.value = 0;
    savedY.value = 0;
    runOnJS(report)(1);
  };

  const pinch = Gesture.Pinch()
    .onUpdate((event) => {
      scale.value = Math.min(Math.max(savedScale.value * event.scale, 0.8), MAX_SCALE);
    })
    .onEnd(() => {
      if (scale.value <= 1) return reset();
      savedScale.value = scale.value;
      x.value = withTiming(clampX(x.value, scale.value));
      y.value = withTiming(clampY(y.value, scale.value));
      savedX.value = clampX(x.value, scale.value);
      savedY.value = clampY(y.value, scale.value);
      runOnJS(report)(scale.value);
    });

  // Panning moves a zoomed photo; at normal size it lets the list swipe to the next photo.
  const pan = Gesture.Pan()
    .manualActivation(true)
    .onTouchesMove((_, manager) => {
      if (savedScale.value > 1) manager.activate();
      else manager.fail();
    })
    .onUpdate((event) => {
      x.value = clampX(savedX.value + event.translationX, scale.value);
      y.value = clampY(savedY.value + event.translationY, scale.value);
    })
    .onEnd(() => {
      savedX.value = x.value;
      savedY.value = y.value;
    });

  const doubleTap = Gesture.Tap()
    .numberOfTaps(2)
    .onEnd((event) => {
      if (savedScale.value > 1) return reset();
      const s = DOUBLE_TAP_SCALE;
      const tx = clampX((width / 2 - event.x) * (s - 1), s);
      const ty = clampY((height / 2 - event.y) * (s - 1), s);
      scale.value = withTiming(s);
      x.value = withTiming(tx);
      y.value = withTiming(ty);
      savedScale.value = s;
      savedX.value = tx;
      savedY.value = ty;
      runOnJS(report)(s);
    });

  const style = useAnimatedStyle(() => ({
    transform: [{ translateX: x.value }, { translateY: y.value }, { scale: scale.value }],
  }));

  return (
    <GestureDetector gesture={Gesture.Simultaneous(pinch, pan, doubleTap)}>
      <View style={{ width, height }} accessible accessibilityLabel="Photo. Pinch or double-tap to zoom.">
        <Animated.View style={[StyleSheet.absoluteFill, style]}>
          <Image source={{ uri }} style={StyleSheet.absoluteFill} contentFit="contain" transition={150} />
        </Animated.View>
      </View>
    </GestureDetector>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: "#000" },
  bar: { position: "absolute", left: 16, right: 16, flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  close: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(255,255,255,0.18)",
  },
  closeText: { color: "#fff", fontSize: 17, fontWeight: "600" },
  counter: { paddingHorizontal: 12, paddingVertical: 6, borderRadius: 14, backgroundColor: "rgba(255,255,255,0.18)" },
  counterText: { color: "#fff", fontSize: 15, fontWeight: "600", fontVariant: ["tabular-nums"] },
});
