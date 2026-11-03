import { api } from "@itam/convex/api";
import { useQuery } from "convex/react";
import { Redirect } from "expo-router";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { authClient } from "../lib/auth-client";

export default function DeniedScreen() {
  const { data: session, isPending } = authClient.useSession();
  const access = useQuery(api.authz.getMyAccess, session ? {} : "skip");

  if (!isPending && !session) {
    return <Redirect href="/" />;
  }

  return (
    <View style={styles.page}>
      <Text style={styles.title}>No Nidus role is assigned to this account.</Text>
      <Text style={styles.body}>
        {access?.user?.membershipSyncError ??
          "Sign-in succeeded. Access stays closed until a company admin assigns you a role (or maps one of your Entra groups, if your company uses single sign-on)."}
      </Text>
      <Pressable onPress={() => void authClient.signOut()}>
        <Text style={styles.link}>Sign out</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, gap: 14, padding: 20 },
  title: { color: "#14221f", fontSize: 26, fontWeight: "700" },
  body: { color: "#3d4f4c", fontSize: 16, lineHeight: 23 },
  link: { color: "#0f6e66", fontSize: 16 },
});
