import { api } from "@itam/convex/api";
import { useQuery } from "convex/react";
import { Redirect, useRouter } from "expo-router";
import { useState } from "react";
import { Pressable, ScrollView, StyleSheet, Text, TextInput } from "react-native";
import { authClient } from "../lib/auth-client";
import { localPasswordProblem } from "../lib/password-policy";

/**
 * Forced password change after signing in with an operator-issued temporary
 * password. The server refuses every other company query until this succeeds
 * (PASSWORD_CHANGE_REQUIRED) and clears the flag only on success.
 */
export default function ChangePasswordScreen() {
  const { data: session, isPending } = authClient.useSession();
  const access = useQuery(api.authz.getMyAccess, session ? {} : "skip");
  const router = useRouter();
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  if (!isPending && !session) {
    return <Redirect href="/" />;
  }
  if (access && access.status === "allowed") {
    return <Redirect href="/home" />;
  }
  const email = access?.user?.email ?? null;

  return (
    <ScrollView contentContainerStyle={styles.page} keyboardShouldPersistTaps="handled">
      <Text style={styles.title}>Choose a new password</Text>
      <Text style={styles.body}>
        You signed in with a temporary password. Set your own password to continue. Use 12 to 128 characters, and not
        your email address.
      </Text>
      {error ? <Text style={styles.error}>{error}</Text> : null}
      <TextInput
        value={current}
        onChangeText={setCurrent}
        secureTextEntry
        autoCapitalize="none"
        textContentType="password"
        placeholder="Temporary password"
        accessibilityLabel="Temporary password"
        style={styles.input}
      />
      <TextInput
        value={next}
        onChangeText={setNext}
        secureTextEntry
        autoCapitalize="none"
        textContentType="newPassword"
        placeholder="New password"
        accessibilityLabel="New password"
        style={styles.input}
      />
      <TextInput
        value={confirm}
        onChangeText={setConfirm}
        secureTextEntry
        autoCapitalize="none"
        textContentType="newPassword"
        placeholder="Confirm new password"
        accessibilityLabel="Confirm new password"
        style={styles.input}
      />
      <Pressable
        style={[styles.button, pending && styles.disabled]}
        disabled={pending || !current || !next}
        onPress={() => {
          const problem = localPasswordProblem(next, email) ?? (next !== confirm ? "The new passwords do not match." : null);
          if (problem) {
            setError(problem);
            return;
          }
          setPending(true);
          setError(null);
          void authClient
            .$fetch<{ ok: boolean }>("/company/change-password", {
              method: "POST",
              body: { currentPassword: current, newPassword: next },
            })
            .then((result) => {
              if (result.error) {
                setError(result.error.message || "Password change failed.");
                setPending(false);
                return;
              }
              setCurrent("");
              setNext("");
              setConfirm("");
              router.replace("/home");
            })
            .catch(() => {
              setError("Password change failed. Check your connection and try again.");
              setPending(false);
            });
        }}
      >
        <Text style={styles.buttonText}>{pending ? "Saving…" : "Save password"}</Text>
      </Pressable>
      <Pressable onPress={() => void authClient.signOut().then(() => router.replace("/"))}>
        <Text style={styles.link}>Sign out</Text>
      </Pressable>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  page: { flexGrow: 1, gap: 14, padding: 20 },
  title: { color: "#14221f", fontSize: 26, fontWeight: "700" },
  body: { color: "#3d4f4c", fontSize: 16, lineHeight: 23 },
  input: { backgroundColor: "#ffffff", borderRadius: 12, fontSize: 16, paddingHorizontal: 12, paddingVertical: 10 },
  error: { color: "#8f2d2d", fontSize: 14, lineHeight: 20 },
  button: { alignSelf: "flex-start", backgroundColor: "#143531", borderRadius: 12, paddingHorizontal: 16, paddingVertical: 12 },
  buttonText: { color: "#f4fbf8", fontSize: 16, fontWeight: "600" },
  disabled: { opacity: 0.6 },
  link: { color: "#0f6e66", fontSize: 16 },
});
