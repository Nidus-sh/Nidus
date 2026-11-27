import { Stack } from "expo-router";
import { useTheme } from "~/lib/theme";

/** The Account sheet has its own stack: colors, notifications, security, plan. */
export default function AccountLayout() {
  const theme = useTheme();
  return (
    <Stack
      screenOptions={{
        headerTintColor: theme.tint,
        headerTitleStyle: { color: theme.text },
        headerStyle: { backgroundColor: theme.groupedBackground },
        contentStyle: { backgroundColor: theme.groupedBackground },
        headerBackButtonDisplayMode: "minimal",
      }}
    />
  );
}
