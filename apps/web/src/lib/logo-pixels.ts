/**
 * Reads a logo's pixels in the browser for color suggestions.
 *
 * The logo is fetched as a blob first and drawn from a local object URL /
 * ImageBitmap, so the canvas is never tainted by the storage origin. SVGs go
 * through an <img> because createImageBitmap does not take SVG blobs everywhere.
 */
export const SAMPLE_SIZE = 96;

export class LogoPixelsError extends Error {}

async function drawable(blob: Blob): Promise<{ source: CanvasImageSource; width: number; height: number; done: () => void }> {
  const isSvg = blob.type.includes("svg");
  if (!isSvg && typeof createImageBitmap === "function") {
    try {
      const bitmap = await createImageBitmap(blob);
      return { source: bitmap, width: bitmap.width, height: bitmap.height, done: () => bitmap.close() };
    } catch {
      // Fall through to <img>, which handles more formats (e.g. ICO in some browsers).
    }
  }
  const url = URL.createObjectURL(isSvg && blob.type !== "image/svg+xml" ? new Blob([blob], { type: "image/svg+xml" }) : blob);
  const image = new Image();
  image.decoding = "async";
  image.src = url;
  try {
    await image.decode();
  } catch {
    URL.revokeObjectURL(url);
    throw new LogoPixelsError("decode");
  }
  // SVGs without width/height report 0; draw them at the sample size.
  const width = image.naturalWidth || SAMPLE_SIZE;
  const height = image.naturalHeight || SAMPLE_SIZE;
  return { source: image, width, height, done: () => URL.revokeObjectURL(url) };
}

/** RGBA pixels of the logo scaled to fit SAMPLE_SIZE (aspect kept, transparent padding). */
export async function readLogoPixels(logoUrl: string, signal?: AbortSignal): Promise<Uint8ClampedArray> {
  const response = await fetch(logoUrl, { signal, credentials: "omit" });
  if (!response.ok) {
    throw new LogoPixelsError(`fetch ${response.status}`);
  }
  const blob = await response.blob();
  const image = await drawable(blob);
  try {
    const scale = Math.min(SAMPLE_SIZE / image.width, SAMPLE_SIZE / image.height);
    const width = Math.max(1, Math.round(image.width * scale));
    const height = Math.max(1, Math.round(image.height * scale));
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext("2d", { willReadFrequently: true });
    if (!context) {
      throw new LogoPixelsError("no 2d context");
    }
    context.drawImage(image.source, 0, 0, width, height);
    return context.getImageData(0, 0, width, height).data;
  } finally {
    image.done();
  }
}
