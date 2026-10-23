import Constants from "expo-constants";
import * as Notifications from "expo-notifications";
import { Platform } from "react-native";

export async function registerFieldPush(
  save: (args: {
    expoPushToken: string;
    platform: "ios" | "android" | "unknown";
  }) => Promise<unknown>,
) {
  const projectId =
    Constants.expoConfig?.extra?.eas?.projectId ?? process.env.EXPO_PUBLIC_EAS_PROJECT_ID;
  if (!projectId) {
    return {
      registered: false as const,
      reason: "Push registration needs EXPO_PUBLIC_EAS_PROJECT_ID. In-app alerts still work.",
    };
  }
  const current = await Notifications.getPermissionsAsync();
  const granted = current.granted || (await Notifications.requestPermissionsAsync()).granted;
  if (!granted) {
    return { registered: false as const, reason: "Notification permission was denied." };
  }
  const token = await Notifications.getExpoPushTokenAsync({ projectId });
  const platform = Platform.OS === "ios" ? "ios" : Platform.OS === "android" ? "android" : "unknown";
  await save({ expoPushToken: token.data, platform });
  return { registered: true as const };
}
