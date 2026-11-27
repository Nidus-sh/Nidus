/**
 * Which camera the scanner opens. A camera the person picked before wins.
 * Otherwise an iPhone used as a webcam (Continuity Camera on a Mac, or a
 * phone camera Windows connects through Phone Link) beats the built-in one,
 * because a phone's rear camera reads small labels far better.
 */
export type CameraOption = { deviceId: string; label: string };

const PHONE = /\b(iphone|ipad|phone link|android|pixel|galaxy)\b/i;
const STORAGE_KEY = "nidus.scanCamera";

export function isPhoneCamera(label: string): boolean {
  return PHONE.test(label);
}

export function preferredCamera(cameras: CameraOption[], saved: string | null): string | null {
  if (saved && cameras.some((camera) => camera.deviceId === saved)) return saved;
  return cameras.find((camera) => isPhoneCamera(camera.label))?.deviceId ?? null;
}

export function savedCamera(): string | null {
  try {
    return window.localStorage.getItem(STORAGE_KEY);
  } catch {
    return null;
  }
}

export function saveCamera(deviceId: string): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, deviceId);
  } catch {
    // Remembering the camera is a convenience only.
  }
}
