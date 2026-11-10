/**
 * Shrinks images in the browser before upload so storage stays small while the
 * picture stays easy to view. Presets are tuned per use:
 * - photo: asset photos, viewed in a ~4:3 card, so 1600px JPEG is plenty.
 * - document: invoice scans and photos, kept larger so small print stays legible.
 * - logo: sidebar/sign-in marks, kept as PNG so transparency survives.
 *
 * Anything the browser cannot decode (HEIC, SVG, animated GIF) uploads unchanged,
 * and if the re-encoded file is not smaller than the original, the original wins.
 */
export type ImagePreset = "photo" | "document" | "logo";

const PRESETS: Record<ImagePreset, { maxEdge: number; type: "image/jpeg" | "image/png"; quality?: number }> = {
  photo: { maxEdge: 1600, type: "image/jpeg", quality: 0.72 },
  document: { maxEdge: 2400, type: "image/jpeg", quality: 0.8 },
  logo: { maxEdge: 512, type: "image/png" },
};

const SKIP_TYPES = new Set(["image/svg+xml", "image/gif"]);

export async function compressImage(file: File, preset: ImagePreset): Promise<Blob> {
  if (!file.type.startsWith("image/") || SKIP_TYPES.has(file.type) || typeof document === "undefined") {
    return file;
  }
  const { maxEdge, type, quality } = PRESETS[preset];
  try {
    const bitmap = await createImageBitmap(file);
    const scale = Math.min(1, maxEdge / Math.max(bitmap.width, bitmap.height));
    const width = Math.max(1, Math.round(bitmap.width * scale));
    const height = Math.max(1, Math.round(bitmap.height * scale));
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext("2d");
    if (!context) {
      bitmap.close();
      return file;
    }
    if (type === "image/jpeg") {
      // JPEG has no alpha; paint white so transparent PNGs don't turn black.
      context.fillStyle = "#fff";
      context.fillRect(0, 0, width, height);
    }
    context.imageSmoothingQuality = "high";
    context.drawImage(bitmap, 0, 0, width, height);
    bitmap.close();
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type, quality));
    if (!blob || blob.size >= file.size) {
      return file;
    }
    return blob;
  } catch {
    return file;
  }
}

/** File name with the extension matching the compressed type. */
export function renameForType(original: string, type: string): string {
  const base = original.replace(/\.[^.]+$/, "") || "image";
  const ext = type === "image/jpeg" ? "jpg" : (type.split("/")[1] ?? "img");
  return `${base}.${ext}`;
}
