import { api } from "@itam/convex/api";
import { useMutation, useQuery } from "convex/react";
import { Link } from "expo-router";
import { ScrollView, StyleSheet, Text, View } from "react-native";
import { FieldNav } from "../components/field-nav";
import { PUSH_PROJECT_MISSING, fieldPushProjectId } from "../lib/push";

export default function InboxScreen() {
  const inbox = useQuery(api.notifications.listMine, {});
  const markRead = useMutation(api.notifications.markRead);
  return (
    <ScrollView contentContainerStyle={styles.page}>
      <Text style={styles.title}>Alerts</Text>
      <Text style={styles.body}>
        Urgent alerts and acknowledgment reminders land here. Tapping a push opens the asset it is about, or this
        Inbox. A local dry run stores the push token without calling Expo.
      </Text>
      {fieldPushProjectId() ? null : <Text style={styles.body}>{PUSH_PROJECT_MISSING}</Text>}
      {(inbox?.notifications ?? []).map((row) => (
        <View key={row.id} style={styles.card}>
          <Text style={styles.name}>
            {row.severity === "urgent" ? "Urgent · " : ""}
            {row.title}
          </Text>
          <Text style={styles.body}>{row.body}</Text>
          {row.href?.startsWith("/asset/") ? (
            <Link href={row.href as `/asset/${string}`} style={styles.link}>
              Open
            </Link>
          ) : null}
          {!row.isRead ? (
            <Text style={styles.link} onPress={() => void markRead({ notificationId: row.id })}>
              Mark read
            </Text>
          ) : null}
        </View>
      ))}
      {inbox && inbox.notifications.length === 0 ? <Text style={styles.body}>No alerts.</Text> : null}
      <FieldNav />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  page: { gap: 12, padding: 20 },
  title: { color: "#14221f", fontSize: 22, fontWeight: "700" },
  name: { fontWeight: "700" },
  body: { color: "#3d4f4c", fontSize: 16, lineHeight: 23 },
  card: { backgroundColor: "#ffffff", borderRadius: 12, gap: 6, padding: 14 },
  link: { color: "#0f6e66" },
});
