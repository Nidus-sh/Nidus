import {
  ConvexBetterAuthProvider,
  type AuthClient,
} from "@convex-dev/better-auth/react";
import { Stack } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { authClient } from "../lib/auth-client";
import { convex } from "../lib/convex";
import { configureForegroundAlerts, useFieldPushTaps } from "../lib/push";

// Alerts show as banners even while the app is open.
configureForegroundAlerts();

export default function RootLayout() {
  useFieldPushTaps();
  return (
    <ConvexBetterAuthProvider
      client={convex}
      authClient={authClient as unknown as AuthClient}
    >
      <StatusBar style="dark" />
      <Stack
        screenOptions={{
          headerStyle: { backgroundColor: "#f3f7f5" },
          headerTintColor: "#143531",
          headerTitleStyle: { fontWeight: "600" },
          contentStyle: { backgroundColor: "#f3f7f5" },
        }}
      >
        <Stack.Screen name="index" options={{ title: "Nidus Field" }} />
        <Stack.Screen name="home" options={{ title: "Home" }} />
        <Stack.Screen name="assets" options={{ title: "Assets" }} />
        <Stack.Screen name="scan" options={{ title: "Scan" }} />
        <Stack.Screen name="counts" options={{ title: "Counts" }} />
        <Stack.Screen name="move" options={{ title: "Move" }} />
        <Stack.Screen name="inbox" options={{ title: "Inbox" }} />
        <Stack.Screen name="asset/[id]" options={{ title: "Asset" }} />
        <Stack.Screen name="change-password" options={{ title: "New password", headerBackVisible: false, gestureEnabled: false }} />
        <Stack.Screen name="denied" options={{ title: "Access denied" }} />
      </Stack>
    </ConvexBetterAuthProvider>
  );
}
