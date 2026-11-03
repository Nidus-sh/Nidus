import { api } from "@itam/convex/api";
import type { Id } from "@itam/convex/dataModel";
import { readConvexError } from "@itam/shared";
import { useMutation, useQuery } from "convex/react";
import { useState } from "react";
import { Image, Pressable, StyleSheet, Text, View } from "react-native";
import {
  deniedMessage,
  isKnownOffline,
  isOfflineError,
  openSettings,
  pickPhoto,
  uploadPhoto,
  type PhotoSource,
} from "../lib/photos";

export const OFFLINE_UPLOAD = "You're offline. Photos need a connection to upload; try again when you're back online.";

export type PhotoOwner =
  | { ownerTable: "assets"; assetId: Id<"assets"> }
  | { ownerTable: "countLines"; countLineId: Id<"countLines"> };

/**
 * Photos on one asset or one count line: the preview first and large, the
 * rest as thumbnails. Anyone who can record photos can take one or choose
 * one. Only assets have a preview. There is no delete API yet, so photos
 * cannot be removed here.
 */
export function PhotoGallery(props: { assetId: Id<"assets"> } | { owner: PhotoOwner; title?: string }) {
  const owner: PhotoOwner = "owner" in props ? props.owner : { ownerTable: "assets", assetId: props.assetId };
  const assetId = owner.ownerTable === "assets" ? owner.assetId : null;
  const title = "title" in props && props.title ? props.title : "Photos";
  const access = useQuery(api.authz.getMyAccess, {});
  const listed = useQuery(api.attachments.listForOwner, owner);
  const generateUploadUrl = useMutation(api.attachments.generateUploadUrl);
  const record = useMutation(api.attachments.record);
  const setPreview = useMutation(api.attachments.setPreview);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [needsSettings, setNeedsSettings] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const canWrite = (access?.permissions ?? []).some((permission) =>
    ["assets.write", "inventory.write", "assets.assign"].includes(permission),
  );
  const photos = (listed?.attachments ?? []).filter((row) => row.kind === "photo" && row.url);
  const preview = photos.find((row) => row.isPreview) ?? photos[0];
  const selected = photos.find((row) => row.id === selectedId) ?? preview;

  async function add(source: PhotoSource) {
    setBusy(true);
    setMessage(null);
    setNeedsSettings(false);
    try {
      const result = await pickPhoto(source);
      if (result.status === "canceled") {
        return;
      }
      if (result.status === "denied") {
        setMessage(deniedMessage(result));
        setNeedsSettings(!result.canAskAgain);
        return;
      }
      if (await isKnownOffline()) {
        setMessage(OFFLINE_UPLOAD);
        return;
      }
      const { uploadUrl } = await generateUploadUrl({});
      const storageId = await uploadPhoto(uploadUrl, result.photo);
      await record({
        ...owner,
        storageId: storageId as Id<"_storage">,
        kind: "photo",
        fileName: result.photo.fileName,
        contentType: result.photo.mimeType,
      });
      setMessage(assetId ? "Photo saved on this asset." : "Photo saved on this count line.");
    } catch (error) {
      setMessage(
        isOfflineError(error)
          ? OFFLINE_UPLOAD
          : readConvexError(error, "Photo upload failed."),
      );
    } finally {
      setBusy(false);
    }
  }

  async function choosePreview(attachmentId: Id<"attachments">) {
    if (!assetId) {
      return;
    }
    setBusy(true);
    setMessage(null);
    try {
      await setPreview({ assetId, attachmentId });
      setMessage("Preview photo updated.");
    } catch (error) {
      setMessage(
        isOfflineError(error)
          ? "You're offline. Try again when you're back online."
          : readConvexError(error, "Could not set the preview."),
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <View style={styles.card}>
      <Text style={styles.heading}>{title}</Text>
      {listed === undefined ? (
        <Text style={styles.meta}>Loading photos…</Text>
      ) : photos.length === 0 ? (
        <Text style={styles.meta}>No photos yet.</Text>
      ) : (
        <>
          {selected?.url ? (
            <View>
              <Image source={{ uri: selected.url }} style={styles.large} accessibilityLabel="Selected photo" />
              {selected.isPreview ? <Text style={styles.badge}>Preview</Text> : null}
            </View>
          ) : null}
          <View style={styles.strip}>
            {photos.map((photo) => (
              <Pressable
                key={photo.id}
                accessibilityRole="button"
                accessibilityLabel={photo.isPreview ? "Preview photo" : "Photo"}
                onPress={() => setSelectedId(photo.id)}
                style={[styles.thumbWrap, photo.id === selected?.id ? styles.thumbSelected : null]}
              >
                <Image source={{ uri: photo.url ?? undefined }} style={styles.thumb} />
                {photo.isPreview ? <Text style={styles.thumbBadge}>★</Text> : null}
              </Pressable>
            ))}
          </View>
          {canWrite && assetId && selected && !selected.isPreview ? (
            <Pressable
              style={[styles.secondary, busy ? styles.disabled : null]}
              disabled={busy}
              onPress={() => void choosePreview(selected.id)}
            >
              <Text style={styles.secondaryText}>Set as preview</Text>
            </Pressable>
          ) : null}
        </>
      )}
      {canWrite ? (
        <View style={styles.row}>
          <Pressable
            style={[styles.button, busy ? styles.disabled : null]}
            disabled={busy}
            onPress={() => void add("camera")}
          >
            <Text style={styles.buttonText}>Take photo</Text>
          </Pressable>
          <Pressable
            style={[styles.secondary, busy ? styles.disabled : null]}
            disabled={busy}
            onPress={() => void add("library")}
          >
            <Text style={styles.secondaryText}>Choose from library</Text>
          </Pressable>
        </View>
      ) : null}
      {message ? <Text style={styles.meta}>{message}</Text> : null}
      {needsSettings ? (
        <Pressable style={styles.secondary} onPress={openSettings}>
          <Text style={styles.secondaryText}>Open Settings</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { backgroundColor: "#ffffff", borderRadius: 12, gap: 10, padding: 14 },
  heading: { color: "#14221f", fontSize: 18, fontWeight: "700" },
  meta: { color: "#5c6f6b", fontSize: 14 },
  large: { borderRadius: 12, height: 220, width: "100%" },
  badge: {
    backgroundColor: "#143531",
    borderRadius: 8,
    color: "#f4fbf8",
    fontSize: 12,
    fontWeight: "700",
    left: 8,
    overflow: "hidden",
    paddingHorizontal: 8,
    paddingVertical: 3,
    position: "absolute",
    top: 8,
  },
  strip: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  thumbWrap: { borderColor: "transparent", borderRadius: 10, borderWidth: 2 },
  thumbSelected: { borderColor: "#0f6e66" },
  thumb: { borderRadius: 8, height: 64, width: 64 },
  thumbBadge: { color: "#f4c542", fontSize: 16, position: "absolute", right: 4, top: 2 },
  row: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  button: { backgroundColor: "#143531", borderRadius: 12, paddingHorizontal: 16, paddingVertical: 12 },
  buttonText: { color: "#f4fbf8", fontWeight: "600" },
  secondary: {
    alignSelf: "flex-start",
    borderColor: "#143531",
    borderRadius: 12,
    borderWidth: 1,
    paddingHorizontal: 16,
    paddingVertical: 12,
  },
  secondaryText: { color: "#143531", fontWeight: "600" },
  disabled: { opacity: 0.5 },
});
