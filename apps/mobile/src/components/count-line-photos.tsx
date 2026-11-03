import { api } from "@itam/convex/api";
import type { Id } from "@itam/convex/dataModel";
import { useQuery } from "convex/react";
import { useNetworkState } from "expo-network";
import { useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { OFFLINE_UPLOAD, PhotoGallery } from "./photo-gallery";

/**
 * Condition photos on the lines of one synced count. Lines only get a server
 * id when they sync, so photos are added after sync and need a connection;
 * nothing is queued offline.
 */
export function CountLinePhotos({ sessionId }: { sessionId: Id<"countSessions"> }) {
  const network = useNetworkState();
  const offline = network.isConnected === false || network.isInternetReachable === false;
  const [showAll, setShowAll] = useState(false);
  const [openLineId, setOpenLineId] = useState<string | null>(null);
  const review = useQuery(
    api.counts.reviewLines,
    offline ? "skip" : { sessionId, onlyDiscrepancies: !showAll },
  );

  return (
    <View style={styles.card}>
      <Text style={styles.heading}>Photos for the last synced count</Text>
      {offline ? (
        <Text style={styles.meta}>{OFFLINE_UPLOAD}</Text>
      ) : review === undefined ? (
        <Text style={styles.meta}>Loading count lines…</Text>
      ) : (
        <>
          <Text style={styles.meta}>
            {review.discrepancies} discrepanc{review.discrepancies === 1 ? "y" : "ies"} in {review.total} lines. Add a
            photo to show the condition or what was found.
          </Text>
          <Pressable onPress={() => setShowAll((value) => !value)}>
            <Text style={styles.link}>{showAll ? "Show discrepancies only" : "Show all lines"}</Text>
          </Pressable>
          {review.lines.length === 0 ? <Text style={styles.meta}>No lines to show.</Text> : null}
          {review.lines.map((line) => {
            const open = openLineId === line.id;
            return (
              <View key={line.id} style={styles.line}>
                <Text style={styles.name}>{line.scannedCode}</Text>
                <Text style={styles.meta}>
                  Counted {line.countedQuantity}
                  {line.expectedQuantity !== null ? `, expected ${line.expectedQuantity}` : ""}
                  {line.discrepancy ? ` · discrepancy (${line.reviewStatus})` : " · matched"}
                </Text>
                <Pressable
                  accessibilityRole="button"
                  onPress={() => setOpenLineId(open ? null : line.id)}
                >
                  <Text style={styles.link}>{open ? "Hide photos" : "Photos"}</Text>
                </Pressable>
                {open ? (
                  <PhotoGallery
                    owner={{ ownerTable: "countLines", countLineId: line.id }}
                    title={`Photos for ${line.scannedCode}`}
                  />
                ) : null}
              </View>
            );
          })}
          {review.truncated ? (
            <Text style={styles.meta}>Showing the first {review.lines.length} lines. Review the rest on the web.</Text>
          ) : null}
        </>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { backgroundColor: "#ffffff", borderRadius: 12, gap: 10, padding: 14 },
  heading: { color: "#14221f", fontSize: 18, fontWeight: "700" },
  meta: { color: "#5c6f6b", fontSize: 14 },
  name: { fontWeight: "700" },
  line: { borderColor: "#e3ebe8", borderRadius: 10, borderWidth: 1, gap: 6, padding: 10 },
  link: { color: "#0f6e66" },
});
