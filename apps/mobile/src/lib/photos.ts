import { ImageManipulator, SaveFormat } from "expo-image-manipulator";
import * as ImagePicker from "expo-image-picker";
import * as Network from "expo-network";
import { Linking } from "react-native";

/** Longest edge of an uploaded photo, in pixels. */
export const PHOTO_MAX_EDGE = 1600;
export const PHOTO_JPEG_QUALITY = 0.8;

export type PhotoSource = "camera" | "library";

export type PickedPhoto = { uri: string; mimeType: "image/jpeg"; fileName: string };

export type PickResult =
  | { status: "picked"; photo: PickedPhoto }
  | { status: "canceled" }
  | { status: "denied"; canAskAgain: boolean; source: PhotoSource };

/** Ask for permission, then take or choose one photo, resized to JPEG. */
export async function pickPhoto(source: PhotoSource): Promise<PickResult> {
  const permission =
    source === "camera"
      ? await ImagePicker.requestCameraPermissionsAsync()
      : await ImagePicker.requestMediaLibraryPermissionsAsync();
  if (!permission.granted) {
    return { status: "denied", canAskAgain: permission.canAskAgain, source };
  }
  const options: ImagePicker.ImagePickerOptions = { mediaTypes: ["images"], quality: 1, exif: false };
  const picked =
    source === "camera"
      ? await ImagePicker.launchCameraAsync(options)
      : await ImagePicker.launchImageLibraryAsync(options);
  const asset = picked.canceled ? undefined : picked.assets[0];
  if (!asset) {
    return { status: "canceled" };
  }
  return { status: "picked", photo: await resizeForUpload(asset) };
}

async function resizeForUpload(asset: ImagePicker.ImagePickerAsset): Promise<PickedPhoto> {
  const context = ImageManipulator.manipulate(asset.uri);
  const { width, height } = asset;
  if (width > PHOTO_MAX_EDGE || height > PHOTO_MAX_EDGE) {
    context.resize(width >= height ? { width: PHOTO_MAX_EDGE } : { height: PHOTO_MAX_EDGE });
  }
  const image = await context.renderAsync();
  const saved = await image.saveAsync({ compress: PHOTO_JPEG_QUALITY, format: SaveFormat.JPEG });
  return { uri: saved.uri, mimeType: "image/jpeg", fileName: `photo-${Date.now()}.jpg` };
}

/** Upload a picked photo to a Convex upload URL and return its storage id. */
export async function uploadPhoto(uploadUrl: string, photo: PickedPhoto): Promise<string> {
  const blob = await (await fetch(photo.uri)).blob();
  const response = await fetch(uploadUrl, {
    method: "POST",
    headers: { "Content-Type": photo.mimeType },
    body: blob,
  });
  if (!response.ok) {
    throw new Error(`Upload failed (${response.status}).`);
  }
  const { storageId } = (await response.json()) as { storageId: string };
  return storageId;
}

/** True only when the phone reports no connection; unknown counts as online. */
export async function isKnownOffline() {
  try {
    const state = await Network.getNetworkStateAsync();
    return state.isConnected === false || state.isInternetReachable === false;
  } catch {
    return false;
  }
}

/** fetch() on React Native rejects with this when the phone has no connection. */
export function isOfflineError(error: unknown) {
  const text = error instanceof Error ? error.message : String(error);
  return /network request failed|network error|offline|internet connection/i.test(text);
}

export function deniedMessage(result: { canAskAgain: boolean; source: PhotoSource }) {
  const what = result.source === "camera" ? "camera" : "photo library";
  return result.canAskAgain
    ? `Allow ${what} access to add photos.`
    : `Photo access to the ${what} is off. Turn it on in Settings.`;
}

export function openSettings() {
  void Linking.openSettings();
}
