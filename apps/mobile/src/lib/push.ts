import { api } from "@itam/convex/api";
import type { ConvexReactClient } from "convex/react";
import * as Application from "expo-application";
import * as Device from "expo-device";
import * as Notifications from "expo-notifications";
import { Platform } from "react-native";
import { apnsEnvironment } from "../../modules/nidus-native/src";

/** Show push alerts as a banner/sound even when the app is in the foreground. */
Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowBanner: true,
    shouldShowList: true,
    shouldPlaySound: true,
    shouldSetBadge: false,
  }),
});

let channelReady = false;

async function ensureAndroidChannel() {
  if (Platform.OS !== "android" || channelReady) return;
  channelReady = true;
  await Notifications.setNotificationChannelAsync("alerts", {
    name: "Alerts",
    importance: Notifications.AndroidImportance.HIGH,
    sound: "default",
  }).catch(() => undefined);
}

/**
 * Requests permission once after sign-in, gets the native push token
 * (APNs hex on iOS, FCM registration token on Android), and registers it with Convex.
 */
export async function registerPushDevice(
  convex: ConvexReactClient,
  pushTokenRef: React.MutableRefObject<string | null>,
) {
  if (!Device.isDevice) return;
  await ensureAndroidChannel();
  const current = await Notifications.getPermissionsAsync();
  let status = current.status;
  if (status === "undetermined") {
    const asked = await Notifications.requestPermissionsAsync();
    status = asked.status;
  }
  if (status !== "granted") return;

  const nativeToken = await Notifications.getDevicePushTokenAsync().catch(() => null);
  const token = typeof nativeToken?.data === "string" ? nativeToken.data.trim() : "";
  if (!token) return;

  pushTokenRef.current = token;
  const environment = Platform.OS === "ios" ? apnsEnvironment() : "production";
  const bundleId = Application.applicationId ?? undefined;
  const platform = Platform.OS === "android" ? ("android" as const) : ("ios" as const);

  await convex
    .mutation(api.push.registerDevice, { token, environment, bundleId, platform })
    .catch(() => undefined);
}

export type PushTap = {
  href: string | null;
  notificationId: string | null;
};

function parseResponse(response: Notifications.NotificationResponse | null): PushTap | null {
  if (!response) return null;
  const data = response.notification.request.content.data as Record<string, unknown> | undefined;
  if (!data) return null;
  const href = typeof data.href === "string" ? data.href : null;
  const notificationId = typeof data.notificationId === "string" ? data.notificationId : null;
  if (!href && !notificationId) return null;
  return { href, notificationId };
}

/** Subscribes to tapped notifications (including the one that cold-launched the app). */
export function listenForPushTaps(onTap: (tap: PushTap) => void) {
  let handledId: string | null = null;
  const emit = (response: Notifications.NotificationResponse | null) => {
    const id = response?.notification.request.identifier ?? null;
    if (id && id === handledId) return;
    const tap = parseResponse(response);
    if (!tap) return;
    handledId = id;
    onTap(tap);
  };

  void Notifications.getLastNotificationResponseAsync().then(emit).catch(() => undefined);
  const sub = Notifications.addNotificationResponseReceivedListener(emit);
  return () => sub.remove();
}
