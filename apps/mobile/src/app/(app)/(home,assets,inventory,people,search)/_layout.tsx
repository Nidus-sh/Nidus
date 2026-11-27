import { Stack } from "expo-router";
import { Platform, View } from "react-native";
import { hasListColumn, ListColumn } from "~/components/list-column";
import { useTheme } from "~/lib/theme";
import { NothingSelected, SidebarButton, useSplitList, useWide } from "~/lib/wide";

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
  const wide = useWide();
  const split = useSplitList();
  const listed = split && hasListColumn(split) ? split : null;
  // Without a pinned sidebar or a list column, the stack's first screen opens the sidebar.
  const sidebarButton = wide && !wide.sidebarPinned && !listed;
  const stack = (
    <Stack
      screenLayout={
        listed
          ? ({ route, children }) => (route.name === listed.listRoute ? <NothingSelected section={listed} /> : children)
          : undefined
      }
      screenOptions={({ navigation, route }) => ({
        ...(sidebarButton && !navigation.canGoBack()
          ? { headerLeft: () => <SidebarButton /> }
          : {}),
        headerLargeTitle: Platform.OS === "ios",
        headerTransparent: Platform.OS === "ios",
        headerTintColor: theme.tint,
        headerLargeTitleShadowVisible: false,
        headerBackButtonDisplayMode: "minimal",
        contentStyle: { backgroundColor: theme.groupedBackground },
        headerStyle: Platform.OS === "android" ? { backgroundColor: theme.groupedBackground } : undefined,
        headerTitleStyle: { color: theme.text },
        // The list column has the title; the record column's empty state needs no header.
        ...(listed && route.name === listed.listRoute ? { headerShown: false } : {}),
      })}
    >
      {root === "home" ? <Stack.Screen name="index" options={{ title: "Home" }} /> : null}
      {root === "assets" ? <Stack.Screen name="assets" options={{ title: "Assets" }} /> : null}
      {root === "inventory" ? <Stack.Screen name="inventory" options={{ title: "Inventory" }} /> : null}
      {root === "people" ? <Stack.Screen name="people" options={{ title: "People" }} /> : null}
      {root === "search" ? <Stack.Screen name="search" options={{ title: "Search" }} /> : null}
    </Stack>
  );
  if (!listed) return stack;
  // Wide layout, list section: the list beside the chosen record, like Mail.
  return (
    <View style={{ flex: 1, flexDirection: "row" }}>
      <ListColumn section={listed} />
      <View style={{ flex: 1 }}>{stack}</View>
    </View>
  );
}
