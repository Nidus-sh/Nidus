/**
 * Camera barcode reading for the web Scan page.
 *
 * Uses the browser's BarcodeDetector where it exists (Chrome/Edge on Android,
 * ChromeOS, macOS). Elsewhere (iOS Safari, Firefox) it lazy-loads zxing-wasm's
 * reader build; its ~0.9 MB wasm is served from this site (hashed under
 * /assets/), never a CDN, and only downloads when someone starts the camera
 * on a browser without BarcodeDetector.
 */

/** Formats matching the mobile app's SCAN_BARCODE_TYPES, in BarcodeDetector names. */
export const NATIVE_FORMATS = [
  "qr_code",
  "code_128",
  "code_39",
  "ean_13",
  "ean_8",
  "upc_a",
  "upc_e",
  "data_matrix",
  "pdf417",
] as const;

/** The same formats in zxing-cpp names. */
export const ZXING_FORMATS = [
  "QRCode",
  "Code128",
  "Code39",
  "EAN13",
  "EAN8",
  "UPCA",
  "UPCE",
  "DataMatrix",
  "PDF417",
] as const;

export type FrameDecoder = {
  engine: "native" | "zxing";
  /** Decode one video frame. Resolves to the first code's text, or null. */
  decode: (video: HTMLVideoElement) => Promise<string | null>;
};

type NativeDetector = { detect: (source: CanvasImageSource) => Promise<Array<{ rawValue: string }>> };
type NativeDetectorClass = {
  new (options: { formats: string[] }): NativeDetector;
  getSupportedFormats?: () => Promise<string[]>;
};

/** Largest frame edge handed to zxing; bigger frames are scaled down (speed). */
const ZXING_MAX_EDGE = 960;

async function nativeDecoder(): Promise<FrameDecoder | null> {
  const Detector = (globalThis as { BarcodeDetector?: NativeDetectorClass }).BarcodeDetector;
  if (!Detector) return null;
  try {
    const supported = (await Detector.getSupportedFormats?.()) ?? [];
    const formats = NATIVE_FORMATS.filter((format) => supported.includes(format));
    if (!formats.includes("qr_code")) return null;
    const detector = new Detector({ formats });
    return {
      engine: "native",
      decode: async (video) => {
        const codes = await detector.detect(video);
        return codes.find((code) => code.rawValue)?.rawValue ?? null;
      },
    };
  } catch {
    return null;
  }
}

async function loadZxing() {
  // Browser only. The guard is a build-time constant, so the server bundle
  // (the Worker) never contains zxing or its wasm.
  if (import.meta.env.SSR) {
    throw new Error("The barcode reader runs in the browser only.");
  }
  return Promise.all([import("zxing-wasm/reader"), import("zxing-wasm/reader/zxing_reader.wasm?url")]);
}

async function zxingDecoder(): Promise<FrameDecoder> {
  const [{ prepareZXingModule, readBarcodes }, { default: wasmUrl }] = await loadZxing();
  await prepareZXingModule({
    overrides: {
      locateFile: (path: string, prefix: string) => (path.endsWith(".wasm") ? wasmUrl : prefix + path),
    },
    fireImmediately: true,
  });
  const canvas = document.createElement("canvas");
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context) throw new Error("Canvas is not available.");
  return {
    engine: "zxing",
    decode: async (video) => {
      const width = video.videoWidth;
      const height = video.videoHeight;
      if (!width || !height) return null;
      const scale = Math.min(1, ZXING_MAX_EDGE / Math.max(width, height));
      canvas.width = Math.round(width * scale);
      canvas.height = Math.round(height * scale);
      context.drawImage(video, 0, 0, canvas.width, canvas.height);
      const image = context.getImageData(0, 0, canvas.width, canvas.height);
      const results = await readBarcodes(image, {
        formats: [...ZXING_FORMATS],
        tryHarder: true,
        maxNumberOfSymbols: 1,
      });
      return results.find((result) => result.isValid && result.text)?.text ?? null;
    },
  };
}

/** Pick the best decoder this browser has. */
export async function createFrameDecoder(): Promise<FrameDecoder> {
  return (await nativeDecoder()) ?? (await zxingDecoder());
}

/** Plain-language reason a camera could not start. */
export function cameraErrorMessage(error: unknown): string {
  const name = error instanceof DOMException || error instanceof Error ? error.name : "";
  switch (name) {
    case "NotAllowedError":
    case "SecurityError":
      return "Camera access is blocked. Allow the camera for this site in your browser settings, or type the code below.";
    case "NotFoundError":
    case "OverconstrainedError":
      return "No camera was found on this device. Type the code below or use a USB/Bluetooth scanner.";
    case "NotReadableError":
    case "AbortError":
      return "The camera is in use by another app. Close it and try again.";
    default:
      return "The camera could not start. Type the code below instead.";
  }
}
