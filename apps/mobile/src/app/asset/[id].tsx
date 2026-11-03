import { api } from "@itam/convex/api";
import type { Id } from "@itam/convex/dataModel";
import { assetLabelPayload } from "@itam/shared";
import { useQuery } from "convex/react";
import { useLocalSearchParams } from "expo-router";
import { ScrollView, StyleSheet, Text, View } from "react-native";
import { FieldNav } from "../../components/field-nav";
import { LabelActions } from "../../components/label-actions";
import { PhotoGallery } from "../../components/photo-gallery";

export default function AssetScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const asset = useQuery(api.assets.get, id ? { assetId: id as never } : "skip");

  return (
    <ScrollView contentContainerStyle={styles.page}>
      {asset === undefined || asset === null ? (
        <Text style={styles.body}>Loading this company's asset…</Text>
      ) : (
        <View style={styles.card}>
          <Text style={styles.tag}>{asset.assetTag}</Text>
          <Text style={styles.title}>{asset.name}</Text>
          <Text style={styles.body}>{asset.statusLabel} · {asset.conditionLabel}</Text>
          <Text style={styles.body}>{asset.locationName ?? "No location"}</Text>
          <Text style={styles.meta}>
            Serials: {asset.serials.length === 0 ? "none" : asset.serials.map((serial) => serial.serialRaw).join(", ")}
          </Text>
          <LabelActions labels={[{ payload: assetLabelPayload(asset.assetTag), name: asset.name }]} />
        </View>
      )}
      {id ? <PhotoGallery assetId={id as Id<"assets">} /> : null}
      <FieldNav />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  page: { gap: 12, padding: 20 },
  card: { backgroundColor: "#ffffff", borderRadius: 12, gap: 6, padding: 14 },
  tag: { color: "#0f6e66", fontWeight: "700" },
  title: { color: "#14221f", fontSize: 22, fontWeight: "700" },
  body: { color: "#3d4f4c", fontSize: 16 },
  meta: { color: "#5c6f6b", fontSize: 14 },
});
