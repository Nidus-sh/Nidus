import { api } from "@itam/convex/api";
import { assetLabelPayload, readConvexError } from "@itam/shared";
import { useMutation, useQuery } from "convex/react";
import { useLocalSearchParams } from "expo-router";
import * as ImagePicker from "expo-image-picker";
import { useState } from "react";
import { Image, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { FieldNav } from "../../components/field-nav";
import { LabelActions } from "../../components/label-actions";

export default function AssetScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const asset = useQuery(api.assets.get, id ? { assetId: id as never } : "skip");
  const photos = useQuery(
    api.attachments.listForOwner,
    id ? { ownerTable: "assets", assetId: id as never } : "skip",
  );
  const uploadUrl = useMutation(api.attachments.generateUploadUrl);
  const record = useMutation(api.attachments.record);
  const [message, setMessage] = useState<string | null>(null);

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
      <Pressable
        style={styles.button}
        onPress={() => {
          if (!id) {
            return;
          }
          void ImagePicker.launchCameraAsync({ mediaTypes: ["images"], quality: 0.5 })
            .then(async (picked) => {
              if (picked.canceled || !picked.assets[0]) {
                return;
              }
              const file = picked.assets[0];
              const { uploadUrl: url } = await uploadUrl({});
              const body = await fetch(file.uri);
              const blob = await body.blob();
              const uploaded = await fetch(url, {
                method: "POST",
                headers: { "Content-Type": file.mimeType ?? "image/jpeg" },
                body: blob,
              });
              const stored = (await uploaded.json()) as { storageId: string };
              await record({
                ownerTable: "assets",
                assetId: id as never,
                storageId: stored.storageId as never,
                kind: "photo",
                fileName: "condition.jpg",
                contentType: file.mimeType ?? "image/jpeg",
              });
              setMessage("Condition photo saved on this asset.");
            })
            .catch((error: unknown) => setMessage(readConvexError(error, "Photo upload failed.")));
        }}
      >
        <Text style={styles.buttonText}>Take condition photo</Text>
      </Pressable>
      {message ? <Text style={styles.meta}>{message}</Text> : null}
      {(photos?.attachments ?? []).map((photo) =>
        photo.url ? <Image key={photo.id} source={{ uri: photo.url }} style={styles.photo} /> : null,
      )}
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
  button: { alignSelf: "flex-start", backgroundColor: "#143531", borderRadius: 12, paddingHorizontal: 16, paddingVertical: 12 },
  buttonText: { color: "#f4fbf8", fontWeight: "600" },
  photo: { borderRadius: 12, height: 180, width: "100%" },
});
