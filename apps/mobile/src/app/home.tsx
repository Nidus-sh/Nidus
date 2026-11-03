import { api } from "@itam/convex/api";
import { ASSIGNMENT_ACK_TEXT, readConvexError } from "@itam/shared";
import { useAction, useMutation, useQuery } from "convex/react";
import { Link, Redirect } from "expo-router";
import { useEffect, useState } from "react";
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { FieldNav } from "../components/field-nav";
import { SignaturePad } from "../components/signature-pad";
import { authClient } from "../lib/auth-client";
import { registerFieldPush } from "../lib/push";

export default function HomeScreen() {
  const { data: session, isPending } = authClient.useSession();
  const access = useQuery(api.authz.getMyAccess, session ? {} : "skip");
  const refresh = useAction(api.entra.refreshMyAccess);
  const assignments = useQuery(api.custody.myAssignments, access?.status === "allowed" ? {} : "skip");
  const pending = useQuery(
    api.custody.pendingAcknowledgments,
    access?.permissions.includes("acknowledgments.respond") ? {} : "skip",
  );
  const sign = useMutation(api.custody.signAcknowledgment);
  const register = useMutation(api.notifications.registerPushToken);
  const delivery = useQuery(
    api.notifications.deliveryMode,
    access?.permissions.includes("notifications.read") ? {} : "skip",
  );
  const [attempted, setAttempted] = useState(false);
  const [pushNote, setPushNote] = useState<string | null>(null);
  const [signerName, setSignerName] = useState("");
  const [strokesJson, setStrokesJson] = useState("");
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    if (!session || attempted || access === undefined || access.status === "password_change_required") {
      return;
    }
    setAttempted(true);
    void refresh({})
      .then((result) => setMessage(result.message))
      .catch((error: unknown) => setMessage(readConvexError(error, "Access check failed.")));
  }, [access, attempted, refresh, session]);

  const pushMode = delivery?.push;
  useEffect(() => {
    if (!pushMode) {
      return;
    }
    void registerFieldPush((args) => register(args), { dryRun: pushMode === "dry_run" })
      .then((result) => {
        if ("reason" in result && result.reason) {
          setPushNote(result.reason);
        }
      })
      .catch((error: unknown) => setPushNote(readConvexError(error, "Push registration failed.")));
  }, [pushMode, register]);

  if (!isPending && !session) {
    return <Redirect href="/" />;
  }
  if (access && access.status === "password_change_required") {
    return <Redirect href="/change-password" />;
  }
  if (access && access.status === "denied") {
    return <Redirect href="/denied" />;
  }

  return (
    <ScrollView contentContainerStyle={styles.page}>
      <Text style={styles.title}>{access?.company?.brandName ?? "Field"}</Text>
      <Text style={styles.body}>{access?.user?.displayName ?? "Checking access…"}</Text>
      {message ? <Text style={styles.meta}>{message}</Text> : null}
      {pushNote ? <Text style={styles.meta}>{pushNote}</Text> : null}
      <Text style={styles.heading}>Assigned to you</Text>
      {(assignments?.assignments ?? []).map((row) => (
        <Link key={row.assignmentId} href={`/asset/${row.assetId}`} style={styles.card}>
          <Text style={styles.tag}>{row.assetTag}</Text>
          <Text style={styles.name}>{row.name}</Text>
          <Text style={styles.meta}>{row.handoffComplete ? "Acknowledgment signed" : "Acknowledgment pending"}</Text>
        </Link>
      ))}
      {assignments && assignments.assignments.length === 0 ? (
        <Text style={styles.meta}>No active assignments in this company.</Text>
      ) : null}
      <Text style={styles.heading}>Pending acknowledgments</Text>
      {(pending?.acknowledgments ?? []).length === 0 ? (
        <Text style={styles.meta}>No acknowledgment is waiting in this company.</Text>
      ) : (
        <View style={styles.card}>
          <Text style={styles.meta}>{ASSIGNMENT_ACK_TEXT}</Text>
          <TextInput
            value={signerName}
            placeholder="Type your name to sign"
            style={styles.input}
            onChangeText={setSignerName}
          />
          <SignaturePad onChange={setStrokesJson} />
        </View>
      )}
      {(pending?.acknowledgments ?? []).map((row) => (
        <View key={row.acknowledgmentId} style={styles.card}>
          <Text style={styles.name}>{row.assetTag} · {row.name}</Text>
          <Text style={styles.meta}>
            {row.emailDelivery === "sent"
              ? "An email was sent. Sign here to complete the handoff."
              : "Sign here. Email is not required to complete the handoff."}
          </Text>
          <Pressable
            onPress={() => {
              void sign({
                acknowledgmentId: row.acknowledgmentId,
                signerName,
                ...(strokesJson ? { strokesJson } : {}),
              }).catch((error: unknown) => setMessage(readConvexError(error, "Could not sign.")));
            }}
          >
            <Text style={styles.link}>Sign acknowledgment</Text>
          </Pressable>
        </View>
      ))}
      <FieldNav />
      <Pressable onPress={() => void authClient.signOut()}>
        <Text style={styles.link}>Sign out</Text>
      </Pressable>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  page: { gap: 12, padding: 20 },
  title: { color: "#14221f", fontSize: 28, fontWeight: "700" },
  heading: { color: "#14221f", fontSize: 18, fontWeight: "700", marginTop: 8 },
  body: { color: "#3d4f4c", fontSize: 16 },
  meta: { color: "#5c6f6b", fontSize: 14, lineHeight: 20 },
  card: { backgroundColor: "#ffffff", borderRadius: 12, gap: 4, padding: 14 },
  tag: { color: "#0f6e66", fontSize: 12, fontWeight: "700" },
  name: { color: "#14221f", fontSize: 16, fontWeight: "600" },
  link: { color: "#0f6e66", fontSize: 15 },
  input: { backgroundColor: "#ffffff", borderRadius: 12, paddingHorizontal: 12, paddingVertical: 10 },
});
