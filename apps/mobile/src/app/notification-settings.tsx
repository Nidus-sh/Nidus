import { useRouter } from "expo-router";
import { Stack } from "expo-router";
import { HeaderTextButton } from "~/components/sheet";
import NotificationSettingsScreen from "./account/notifications";

/** Notification settings opened from the Inbox. */
export default function NotificationSettingsSheet() {
  const router = useRouter();
  return (
    <>
      <NotificationSettingsScreen />
      <Stack.Screen options={{ headerRight: () => <HeaderTextButton label="Done" bold onPress={() => router.back()} /> }} />
    </>
  );
}
