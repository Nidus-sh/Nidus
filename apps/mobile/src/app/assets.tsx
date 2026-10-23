import { api } from "@itam/convex/api";
import { useAction, useQuery } from "convex/react";
import { Link, Redirect } from "expo-router";
import { useEffect, useState } from "react";
import { FlatList, Pressable, StyleSheet, Text, View } from "react-native";
import { authClient } from "../lib/auth-client";

export default function AssetsScreen() {
  const { data: session, isPending } = authClient.useSession();
  const access = useQuery(api.authz.getMyAccess, session ? {} : "skip");
  const assets = useQuery(
    api.assets.list,
    access?.permissions.includes("assets.read") ? {} : "skip",
  );
  const refresh = useAction(api.entra.refreshMyAccess);
  const [attempted, setAttempted] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    if (!session || attempted) {
      return;
    }
    setAttempted(true);
    void refresh({})
      .then((result) => setMessage(result.message))
      .catch((error: unknown) => {
        setMessage(error instanceof Error ? error.message : "Access check failed.");
      });
  }, [attempted, refresh, session]);

  if (!isPending && !session) {
    return <Redirect href="/" />;
  }

  if (access && access.status !== "pending" && access.status !== "allowed" && access.status !== "signed_out") {
    return <Redirect href="/denied" />;
  }

  const rows = assets?.assets ?? [];

  return (
    <View style={styles.page}>
      <Text style={styles.lead}>
        {access?.user ? access.user.displayName : "Checking access…"}
      </Text>
      {message ? <Text style={styles.meta}>{message}</Text> : null}
      <Link href="/scan" style={styles.link}>
        Open camera scaffold
      </Link>
      {assets === undefined ? (
        <Text style={styles.meta}>Loading the asset list…</Text>
      ) : rows.length === 0 ? (
        <Text style={styles.body}>
          No assets yet. Records are created by IT, not by a scan or a discovery source.
        </Text>
      ) : (
        <FlatList
          data={rows}
          keyExtractor={(item) => item.id}
          contentContainerStyle={styles.list}
          renderItem={({ item }) => (
            <View style={styles.card}>
              <Text style={styles.tag}>{item.assetTag}</Text>
              <Text style={styles.name}>{item.name}</Text>
              <Text style={styles.meta}>
                {item.categoryName} · {item.statusLabel}
              </Text>
            </View>
          )}
        />
      )}
      <Pressable
        onPress={() => {
          void authClient.signOut();
        }}
      >
        <Text style={styles.link}>Sign out</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, gap: 12, padding: 20 },
  lead: { color: "#14221f", fontSize: 22, fontWeight: "700" },
  body: { color: "#3d4f4c", fontSize: 16, lineHeight: 23 },
  meta: { color: "#5c6f6b", fontSize: 14, lineHeight: 20 },
  link: { color: "#0f6e66", fontSize: 15 },
  list: { gap: 10 },
  card: { backgroundColor: "#ffffff", borderRadius: 12, gap: 4, padding: 14 },
  tag: { color: "#0f6e66", fontSize: 12, fontWeight: "700" },
  name: { color: "#14221f", fontSize: 17, fontWeight: "600" },
});
