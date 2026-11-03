import { FIELD_PUSH_CHANNEL_ID, fieldRouteForPush } from "@itam/shared";
import Constants from "expo-constants";
import * as Notifications from "expo-notifications";
import { router } from "expo-router";
import { useEffect } from "react";
import { Platform } from "react-native";

/** Shown in the app (Home, Inbox) when this build cannot get a push token. */
export const PUSH_PROJECT_MISSING =
  "Push notifications are off in this build: it has no EAS project id. Set expo.extra.eas.projectId in app.json or EXPO_PUBLIC_EAS_PROJECT_ID, then rebuild. Alerts still appear in the Inbox.";

/** EAS project id from app.json `extra.eas.projectId`, else `EXPO_PUBLIC_EAS_PROJECT_ID`. */
export function fieldPushProjectId(): string | null {
  const fromConfig: unknown = Constants.expoConfig?.extra?.eas?.projectId;
  const id =
    (typeof fromConfig === "string" ? fromConfig.trim() : "") || process.env.EXPO_PUBLIC_EAS_PROJECT_ID?.trim() || "";
  return id || null;
}

/**
 * Show alerts while the app is open (banner, list, sound). Without a
 * handler, a push that arrives in the foreground is silently dropped.
 * Android only shows the drop-down banner when sound is on.
 */
export function configureForegroundAlerts() {
  Notifications.setNotificationHandler({
    handleNotification: async () => ({
      shouldShowBanner: true,
      shouldShowList: true,
      shouldPlaySound: true,
      shouldSetBadge: false,
    }),
  });
}

/** Android 13+ needs a channel before it shows the permission prompt or a token. */
async function ensureAndroidChannel() {
  if (Platform.OS !== "android") {
    return;
  }
  await Notifications.setNotificationChannelAsync(FIELD_PUSH_CHANNEL_ID, {
    name: "Alerts",
    importance: Notifications.AndroidImportance.HIGH,
    lightColor: "#143531",
  });
}

export async function registerFieldPush(
  save: (args: {
    expoPushToken: string;
    platform: "ios" | "android" | "unknown";
  }) => Promise<unknown>,
  options?: { dryRun?: boolean },
) {
  const projectId = fieldPushProjectId();
  const platform = Platform.OS === "ios" ? "ios" : Platform.OS === "android" ? "android" : "unknown";
  if (!projectId) {
    if (options?.dryRun) {
      await save({ expoPushToken: "ExponentPushToken[itam-local-preview]", platform });
      return {
        registered: true as const,
        dryRun: true as const,
        reason: "Local preview registered a fixture push token. Expo was not called.",
      };
    }
    return {
      registered: false as const,
      dryRun: false as const,
      reason: PUSH_PROJECT_MISSING,
    };
  }
  await ensureAndroidChannel();
  const current = await Notifications.getPermissionsAsync();
  const granted = current.granted || (await Notifications.requestPermissionsAsync()).granted;
  if (!granted) {
    return { registered: false as const, reason: "Notification permission was denied. Alerts still appear in the Inbox." };
  }
  const token = await Notifications.getExpoPushTokenAsync({ projectId });
  await save({ expoPushToken: token.data, platform });
  return { registered: true as const, dryRun: false as const };
}

function openFromResponse(response: Notifications.NotificationResponse | null) {
  if (!response || response.actionIdentifier !== Notifications.DEFAULT_ACTION_IDENTIFIER) {
    return;
  }
  const route = fieldRouteForPush(response.notification.request.content.data);
  if (route.pathname === "/asset/[id]") {
    router.push({ pathname: "/asset/[id]", params: route.params });
  } else {
    router.push("/inbox");
  }
}

/**
 * Tapping a push opens the asset it is about, or the Inbox. Covers taps
 * that launched the app (cold start) and taps while it was running.
 * Mount once, in the root layout.
 */
export function useFieldPushTaps() {
  useEffect(() => {
    if (Platform.OS === "web") {
      return;
    }
    const launched = Notifications.getLastNotificationResponse();
    if (launched) {
      openFromResponse(launched);
      Notifications.clearLastNotificationResponse();
    }
    const subscription = Notifications.addNotificationResponseReceivedListener((response) => {
      openFromResponse(response);
      Notifications.clearLastNotificationResponse();
    });
    return () => subscription.remove();
  }, []);
}
