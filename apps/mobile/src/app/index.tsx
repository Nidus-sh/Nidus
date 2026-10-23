import { api } from "@itam/convex/api";
import { useConvexConnectionState, useQuery } from "convex/react";
import { Redirect, useRouter } from "expo-router";
import { useEffect, useState } from "react";
import { Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import { authClient } from "../lib/auth-client";
import { loadCompanySlug, saveCompanySlug } from "../lib/company";
import { convexIsPlaceholder } from "../lib/convex";

export default function SignInScreen() {
  const { data: session, isPending } = authClient.useSession();
  const connection = useConvexConnectionState();
  const health = useQuery(api.system.health, convexIsPlaceholder ? "skip" : {});
  const [company, setCompany] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const router = useRouter();
  const branding = useQuery(
    api.tenants.previewBySlug,
    convexIsPlaceholder || company.trim().length < 2 ? "skip" : { slug: company },
  );

  useEffect(() => {
    void loadCompanySlug().then(setCompany);
  }, []);

  if (!isPending && session) {
    return <Redirect href="/home" />;
  }

  return (
    <View style={styles.page}>
      <Text style={styles.kicker}>{branding?.brandName ?? "FIELD"}</Text>
      <Text style={styles.title}>
        {branding ? branding.name : "Sign in with your company account."}
      </Text>
      <Text style={styles.body}>
        The Microsoft redirect returns through the itam:// deep link. This device only sees the signed-in company.
      </Text>
      <TextInput
        value={company}
        autoCapitalize="none"
        placeholder="Company slug"
        style={styles.input}
        onChangeText={(value) => {
          setCompany(value);
          void saveCompanySlug(value);
        }}
      />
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
          void saveCompanySlug(company)
            .then(() =>
              authClient.signIn.social({
                provider: "microsoft",
                callbackURL: "/home",
              }),
            )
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
        <Text style={styles.buttonText}>{pending ? "Opening Microsoft…" : "Continue with Microsoft"}</Text>
      </Pressable>
      <Pressable onPress={() => router.push("/scan")}>
        <Text style={styles.link}>Open scanner</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, gap: 14, padding: 20 },
  kicker: { color: "#0f6e66", fontSize: 12, fontWeight: "700", letterSpacing: 1.4 },
  title: { color: "#14221f", fontSize: 28, fontWeight: "700" },
  body: { color: "#3d4f4c", fontSize: 16, lineHeight: 23 },
  input: { backgroundColor: "#ffffff", borderRadius: 12, fontSize: 16, paddingHorizontal: 12, paddingVertical: 10 },
  meta: { color: "#5c6f6b", fontSize: 13 },
  error: { color: "#8f2d2d", fontSize: 14, lineHeight: 20 },
  button: { alignSelf: "flex-start", backgroundColor: "#143531", borderRadius: 12, paddingHorizontal: 16, paddingVertical: 12 },
  buttonText: { color: "#f4fbf8", fontSize: 16, fontWeight: "600" },
  link: { color: "#0f6e66", fontSize: 15 },
});
