import { Host } from "@expo/ui";
import { useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Glyph } from "./ui";
import { useSession } from "~/lib/session";
import { useTheme } from "~/lib/theme";

/**
 * Above the whole app in the public demo, like the Swift app's `DemoBanner`: it says the demo
 * is shared and resets every night, with an Exit demo button. It sits above the app rather
 * than over it, so the top bar's buttons stay reachable.
 */
export function DemoBanner() {
  const session = useSession();
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const [leaving, setLeaving] = useState(false);
  if (!session.isDemo) return null;
  return (
    <View
      style={[
        styles.bar,
        {
          paddingTop: insets.top + 6,
          paddingLeft: Math.max(insets.left, 16),
          paddingRight: Math.max(insets.right, 16),
          backgroundColor: theme.dark ? "#1c1c1e" : "#ffffff",
          borderBottomColor: theme.separator,
        },
      ]}
    >
      <Host matchContents>
        <Glyph name="play" color={theme.tint} size={20} />
      </Host>
      <View style={styles.text}>
        <Text style={[styles.title, { color: theme.text }]} numberOfLines={1}>
          Nidus demo
        </Text>
        <Text style={[styles.subtitle, { color: theme.secondaryText }]} numberOfLines={1}>
          Shared, and resets every night.
        </Text>
      </View>
      <Pressable
        accessibilityRole="button"
        disabled={leaving}
        onPress={() => {
          setLeaving(true);
          void session.signOut().finally(() => setLeaving(false));
        }}
        style={({ pressed }) => [styles.exit, { backgroundColor: theme.tint, opacity: pressed || leaving ? 0.7 : 1 }]}
      >
        <Text style={[styles.exitLabel, { color: theme.onTint }]}>{leaving ? "Leaving…" : "Exit demo"}</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  bar: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingBottom: 8,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  text: { flex: 1 },
  title: { fontSize: 15, fontWeight: "600" },
  subtitle: { fontSize: 13 },
  exit: { borderRadius: 999, paddingHorizontal: 14, paddingVertical: 7 },
  exitLabel: { fontSize: 15, fontWeight: "600" },
});
