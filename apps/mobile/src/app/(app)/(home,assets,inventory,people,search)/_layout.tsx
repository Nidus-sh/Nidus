import { Stack } from "expo-router";
import { Platform } from "react-native";
import { useTheme } from "~/lib/theme";

/** Each tab's root screen; every other screen in this folder can be pushed from any tab. */
export const unstable_settings = {
  home: { anchor: "index" },
  assets: { anchor: "assets" },
  inventory: { anchor: "inventory" },
  people: { anchor: "people" },
  search: { anchor: "search" },
};

export default function TabStack({ segment }: { segment: string }) {
  const theme = useTheme();
  const root = segment.replace(/[()]/g, "");
  return (
    <Stack
      screenOptions={{
        headerLargeTitle: Platform.OS === "ios",
        headerTransparent: Platform.OS === "ios",
        headerTintColor: theme.tint,
        headerLargeTitleShadowVisible: false,
        headerBackButtonDisplayMode: "minimal",
        contentStyle: { backgroundColor: theme.groupedBackground },
        headerStyle: Platform.OS === "android" ? { backgroundColor: theme.groupedBackground } : undefined,
        headerTitleStyle: { color: theme.text },
      }}
    >
      {root === "home" ? <Stack.Screen name="index" options={{ title: "Home" }} /> : null}
      {root === "assets" ? <Stack.Screen name="assets" options={{ title: "Assets" }} /> : null}
      {root === "inventory" ? <Stack.Screen name="inventory" options={{ title: "Inventory" }} /> : null}
      {root === "people" ? <Stack.Screen name="people" options={{ title: "People" }} /> : null}
      {root === "search" ? <Stack.Screen name="search" options={{ title: "Search" }} /> : null}
    </Stack>
  );
}
