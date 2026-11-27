import { ImageManipulator, SaveFormat } from "expo-image-manipulator";
import { NETWORK_ERROR } from "./auth";

/**
 * Uploads a file to a URL the server signed (R2 through the Worker's `/files/*`,
 * never Convex storage) and returns the `storageId` the matching `record`
 * mutation takes.
 */
export async function uploadToSignedUrl(uploadUrl: string, fileUri: string, contentType: string) {
  const file = await fetch(fileUri);
  const body = await file.blob();
  let response: Response;
  try {
    response = await fetch(uploadUrl, { method: "POST", headers: { "content-type": contentType }, body });
  } catch {
    throw new Error(NETWORK_ERROR);
  }
  if (!response.ok) throw new Error("The file did not upload. Try again.");
  const stored = (await response.json().catch(() => null)) as { storageId?: string } | null;
  if (!stored?.storageId) throw new Error("The file did not upload. Try again.");
  return stored.storageId;
}

/** Longest side at most 1600 px as JPEG (matches web photo uploads), so uploads stay small. */
export async function preparePhoto(uri: string, width?: number, height?: number) {
  const longest = Math.max(width ?? 0, height ?? 0);
  const context = ImageManipulator.manipulate(uri);
  if (longest > 1600) {
    context.resize(width && height && width >= height ? { width: 1600 } : { height: 1600 });
  }
  const image = await context.renderAsync();
  const saved = await image.saveAsync({ compress: 0.72, format: SaveFormat.JPEG });
  return saved.uri;
}
