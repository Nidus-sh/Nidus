import * as Linking from "expo-linking";
import { Stack } from "expo-router";
import * as SplashScreen from "expo-splash-screen";
import { StatusBar } from "expo-status-bar";
import { useEffect } from "react";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { KeyboardProvider } from "react-native-keyboard-controller";
import { SessionProvider, signupToken, useSession } from "~/lib/session";
import { ThemeProvider, useTheme } from "~/lib/theme";

void SplashScreen.preventAutoHideAsync();
SplashScreen.setOptions({ fade: true, duration: 200 });

export default function RootLayout() {
  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <KeyboardProvider>
        <SessionProvider>
          <ThemeProvider>
            <Gate />
          </ThemeProvider>
        </SessionProvider>
      </KeyboardProvider>
    </GestureHandlerRootView>
  );
}

/** Routes drawn without a sheet's header. */
const FULL_SCREEN = new Set(["index", "sign-in", "change-password-required", "(app)", "scan"]);

const sheet = {
  presentation: "modal",
  headerShown: true,
  headerLargeTitle: false,
} as const;

/** Sign-in until there is a session, then the app (or the forced password change). */
function Gate() {
  const session = useSession();
  const theme = useTheme();
  const { phase, access } = session;

  useEffect(() => {
    if (phase !== "restoring") void SplashScreen.hideAsync();
  }, [phase]);

  // A company created in the app is confirmed from its emailed link (Universal Link / App Link).
  const url = Linking.useLinkingURL();
  useEffect(() => {
    const token = url ? signupToken(url) : null;
    if (token) session.setPendingSignupToken(token);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [url]);

  const signedIn = phase === "signedIn";
  const mustChange = signedIn && access?.status === "password_change_required";

  return (
    <>
      <StatusBar style={!signedIn || theme.dark ? "light" : "dark"} />
      <Stack
        screenOptions={({ route }) =>
          // Every route outside the app shell and sign-in is a sheet opened from some screen.
          FULL_SCREEN.has(route.name)
            ? { headerShown: false, contentStyle: { backgroundColor: theme.groupedBackground } }
            : {
                ...sheet,
                headerTintColor: theme.tint,
                headerTitleStyle: { color: theme.text },
                headerStyle: { backgroundColor: theme.groupedBackground },
                contentStyle: { backgroundColor: theme.groupedBackground },
              }
        }
      >
        <Stack.Screen name="index" options={{ animation: "none" }} />
        <Stack.Protected guard={!signedIn && phase !== "restoring"}>
          <Stack.Screen name="sign-in" />
          <Stack.Screen name="create-company" options={{ title: "Create a company" }} />
        </Stack.Protected>
        <Stack.Protected guard={mustChange}>
          <Stack.Screen name="change-password-required" />
        </Stack.Protected>
        <Stack.Protected guard={signedIn && !mustChange}>
          <Stack.Screen name="(app)" />
          <Stack.Screen name="scan" options={{ presentation: "fullScreenModal", animation: "fade" }} />
          <Stack.Screen name="sign-receipt/[id]" options={{ ...sheet, presentation: "fullScreenModal" }} />
        </Stack.Protected>
      </Stack>
    </>
  );
}
