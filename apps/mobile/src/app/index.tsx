import { api } from "@itam/convex/api";
import { useConvexConnectionState, useQuery } from "convex/react";
import { Link, Redirect } from "expo-router";
import { useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { authClient } from "../lib/auth-client";
import { convexIsPlaceholder } from "../lib/convex";

export default function SignInScreen() {
  const { data: session, isPending } = authClient.useSession();
  const connection = useConvexConnectionState();
  const health = useQuery(api.system.health, convexIsPlaceholder ? "skip" : {});
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  if (!isPending && session) {
    return <Redirect href="/assets" />;
  }

  return (
    <View style={styles.page}>
      <Text style={styles.kicker}>FIELD</Text>
      <Text style={styles.title}>Sign in with your organization account.</Text>
      <Text style={styles.body}>
        The Microsoft redirect returns through the itam:// deep link. The session
        cookie is stored in the device secure store.
      </Text>
      <Text style={styles.meta}>
        {convexIsPlaceholder
          ? "Convex URL is still the placeholder in .env."
          : connection.isWebSocketConnected && health?.ok
            ? "Connected to Convex"
            : "Connecting to Convex…"}
      </Text>
      {error ? <Text style={styles.error}>{error}</Text> : null}
      <Pressable
        style={styles.button}
        disabled={pending}
        onPress={() => {
          setPending(true);
          setError(null);
          void authClient
            .signIn.social({
              provider: "microsoft",
              callbackURL: "/assets",
            })
            .then((result) => {
              if (result.error) {
                setError(result.error.message ?? "Microsoft sign-in failed.");
                setPending(false);
              }
            })
            .catch((caught: unknown) => {
              setError(caught instanceof Error ? caught.message : "Microsoft sign-in failed.");
              setPending(false);
            });
        }}
      >
        <Text style={styles.buttonText}>
          {pending ? "Opening Microsoft…" : "Continue with Microsoft"}
        </Text>
      </Pressable>
      <Link href="/scan" style={styles.link}>
        Camera scaffold
      </Link>
    </View>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, gap: 14, padding: 20 },
  kicker: { color: "#0f6e66", fontSize: 12, fontWeight: "700", letterSpacing: 1.4 },
  title: { color: "#14221f", fontSize: 28, fontWeight: "700" },
  body: { color: "#3d4f4c", fontSize: 16, lineHeight: 23 },
  meta: { color: "#5c6f6b", fontSize: 13 },
  error: { color: "#8f2d2d", fontSize: 14, lineHeight: 20 },
  button: { alignSelf: "flex-start", backgroundColor: "#143531", borderRadius: 12, paddingHorizontal: 16, paddingVertical: 12 },
  buttonText: { color: "#f4fbf8", fontSize: 16, fontWeight: "600" },
  link: { color: "#0f6e66", fontSize: 15 },
});
