import { type EventSubscription, Platform, requireOptionalNativeModule } from "expo-modules-core";

type Native = {
  unavailableReason(): string | null;
  readBy: string;
  read(fileUri: string, contentType: string, assetCategories: string[], stockCategories: string[]): Promise<string>;
  addListener(event: "onProgress", listener: (event: { message: string }) => void): EventSubscription;
};

const native = Platform.OS === "ios" ? requireOptionalNativeModule<Native>("InvoiceReader") : null;

/** Why on-device reading can't run here (Android, older iPhones, Apple Intelligence off), or null when it can. */
export function unavailableReason(): string | null {
  if (!native) return Platform.OS === "android" ? "Reading on the device needs Apple Intelligence on an iPhone or iPad." : "On-device reading isn't available.";
  return native.unavailableReason();
}

export const READ_BY = native?.readBy ?? "apple:on-device";

/** Reads a downloaded invoice file on this device. Returns the `DeviceInvoiceRead` the server's `saveDeviceRead` takes. */
export async function readOnDevice(
  fileUri: string,
  contentType: string,
  categories: { asset: string[]; stock: string[] },
  onProgress: (message: string) => void,
) {
  if (!native) throw new Error(unavailableReason() ?? "On-device reading isn't available.");
  const subscription = native.addListener("onProgress", (event) => onProgress(event.message));
  try {
    return JSON.parse(await native.read(fileUri, contentType, categories.asset, categories.stock)) as Record<string, unknown>;
  } finally {
    subscription.remove();
  }
}
