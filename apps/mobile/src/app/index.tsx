import { api } from "@itam/convex/api";
import { useConvexConnectionState, useQuery } from "convex/react";
import { Redirect, useRouter } from "expo-router";
import { useEffect, useState } from "react";
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { authClient } from "../lib/auth-client";
import { loadCompanySlug, saveCompanySlug } from "../lib/company";
import { convexIsPlaceholder } from "../lib/convex";

type Pending = "password" | "microsoft" | null;

/**
 * Company sign-in. The slug picks the company (sent as x-itam-company by the
 * auth client). Email + password is the default; "Continue with Microsoft"
 * shows only when the company has the SSO add-on configured
 * (companyUsers.signInOptions). The session cookie is kept in
 * expo-secure-store by the Better Auth Expo plugin.
 */
export default function SignInScreen() {
  const { data: session, isPending } = authClient.useSession();
  const connection = useConvexConnectionState();
  const health = useQuery(api.system.health, convexIsPlaceholder ? "skip" : {});
  const [company, setCompany] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState<Pending>(null);
  const router = useRouter();
  const slug = company.trim().toLowerCase();
  const ready = !convexIsPlaceholder && slug.length >= 2;
  const branding = useQuery(api.tenants.previewBySlug, ready ? { slug } : "skip");
  const options = useQuery(api.companyUsers.signInOptions, ready ? { slug } : "skip");

  useEffect(() => {
    void loadCompanySlug().then(setCompany);
  }, []);

  if (!isPending && session) {
    // Home sends a temporary-password session on to /change-password.
    return <Redirect href="/home" />;
  }

  const unknownCompany = options !== undefined && !options.found;

  return (
    <ScrollView contentContainerStyle={styles.page} keyboardShouldPersistTaps="handled">
      <Text style={styles.kicker}>{branding?.brandName ?? "FIELD"}</Text>
      <Text style={styles.title}>{branding ? branding.name : "Sign in with your company account."}</Text>
      <TextInput
        value={company}
        autoCapitalize="none"
        autoCorrect={false}
        placeholder="Company slug"
        accessibilityLabel="Company slug"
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
      {unknownCompany ? <Text style={styles.error}>No active company uses that slug.</Text> : null}
      {error ? <Text style={styles.error}>{error}</Text> : null}

      {options?.passwordEnabled ? (
        <View style={styles.form}>
          <TextInput
            value={email}
            autoCapitalize="none"
            autoCorrect={false}
            autoComplete="email"
            keyboardType="email-address"
            textContentType="username"
            placeholder="Email"
            accessibilityLabel="Email"
            style={styles.input}
            onChangeText={setEmail}
          />
          <TextInput
            value={password}
            secureTextEntry
            autoCapitalize="none"
            autoComplete="password"
            textContentType="password"
            placeholder="Password"
            accessibilityLabel="Password"
            style={styles.input}
            onChangeText={setPassword}
          />
          <Pressable
            style={[styles.button, pending !== null && styles.disabled]}
            disabled={pending !== null || !email.trim() || !password}
            onPress={() => {
              setPending("password");
              setError(null);
              void saveCompanySlug(slug)
                .then(() =>
                  authClient.$fetch<{ ok: boolean; mustChangePassword?: boolean }>("/company/sign-in", {
                    method: "POST",
                    body: { email: email.trim(), password },
                  }),
                )
                .then((result) => {
                  if (result.error) {
                    setError("Sign-in failed. Check your email and password for this company.");
                    setPending(null);
                    return;
                  }
                  setPassword("");
                  // The Expo plugin stored the session cookie and refreshes useSession.
                  router.replace(result.data?.mustChangePassword ? "/change-password" : "/home");
                })
                .catch(() => {
                  setError("Sign-in failed. Check your connection and try again.");
                  setPending(null);
                });
            }}
          >
            <Text style={styles.buttonText}>{pending === "password" ? "Signing in…" : "Sign in"}</Text>
          </Pressable>
        </View>
      ) : null}

      {options?.microsoftEnabled ? (
        <Pressable
          style={[options.passwordEnabled ? styles.secondaryButton : styles.button, pending !== null && styles.disabled]}
          disabled={pending !== null}
          onPress={() => {
            setPending("microsoft");
            setError(null);
            void saveCompanySlug(slug)
              .then(() => authClient.signIn.social({ provider: "microsoft", callbackURL: "/home" }))
              .then((result) => {
                if (result.error) {
                  setError(result.error.message ?? "Microsoft sign-in failed.");
                  setPending(null);
                }
              })
              .catch((caught: unknown) => {
                setError(caught instanceof Error ? caught.message : "Microsoft sign-in failed.");
                setPending(null);
              });
          }}
        >
          <Text style={options.passwordEnabled ? styles.secondaryText : styles.buttonText}>
            {pending === "microsoft" ? "Opening Microsoft…" : "Continue with Microsoft"}
          </Text>
        </Pressable>
      ) : null}

      <Pressable onPress={() => router.push("/scan")}>
        <Text style={styles.link}>Open scanner</Text>
      </Pressable>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  page: { flexGrow: 1, gap: 14, padding: 20 },
  kicker: { color: "#0f6e66", fontSize: 12, fontWeight: "700", letterSpacing: 1.4 },
  title: { color: "#14221f", fontSize: 28, fontWeight: "700" },
  form: { gap: 12 },
  input: { backgroundColor: "#ffffff", borderRadius: 12, fontSize: 16, paddingHorizontal: 12, paddingVertical: 10 },
  meta: { color: "#5c6f6b", fontSize: 13 },
  error: { color: "#8f2d2d", fontSize: 14, lineHeight: 20 },
  button: { alignSelf: "flex-start", backgroundColor: "#143531", borderRadius: 12, paddingHorizontal: 16, paddingVertical: 12 },
  buttonText: { color: "#f4fbf8", fontSize: 16, fontWeight: "600" },
  secondaryButton: { alignSelf: "flex-start", borderColor: "#143531", borderRadius: 12, borderWidth: 1, paddingHorizontal: 16, paddingVertical: 12 },
  secondaryText: { color: "#143531", fontSize: 16, fontWeight: "600" },
  disabled: { opacity: 0.6 },
  link: { color: "#0f6e66", fontSize: 15 },
});
