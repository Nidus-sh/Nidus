/**
 * Where people get the Nidus apps. iPhone and iPad go through the App Store
 * (the operator sets the link); Mac and Windows installers are uploaded by the
 * operator and downloaded from the dashboard.
 */

export const DOWNLOAD_PLATFORMS = ["mac", "windows"] as const;
export type DownloadPlatform = (typeof DOWNLOAD_PLATFORMS)[number];

export const DOWNLOAD_PLATFORM_LABELS: Record<DownloadPlatform, string> = {
  mac: "Mac",
  windows: "Windows",
};

/** File extensions the operator may upload for each platform. */
export const DOWNLOAD_EXTENSIONS: Record<DownloadPlatform, readonly string[]> = {
  mac: [".dmg", ".pkg", ".zip"],
  windows: [".exe", ".msi", ".msix", ".msixbundle"],
};

export const DOWNLOAD_VERSION_PATTERN = /^\d+(\.\d+){0,3}([-+][0-9A-Za-z.-]{1,32})?$/;

/** Apple's App Store product pages. Anything else is refused. */
export function isAppStoreUrl(value: string): boolean {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return false;
  }
  return url.protocol === "https:" && url.hostname === "apps.apple.com" && url.pathname.length > 1;
}

/** Normalizes the link the operator typed: trims it, and an empty value means no link. */
export function cleanAppStoreUrl(value: string | null | undefined): string | null {
  const trimmed = (value ?? "").trim();
  if (!trimmed) {
    return null;
  }
  return isAppStoreUrl(trimmed) ? trimmed : null;
}

export function downloadExtensionOk(platform: DownloadPlatform, fileName: string): boolean {
  const lower = fileName.toLowerCase();
  return DOWNLOAD_EXTENSIONS[platform].some((extension) => lower.endsWith(extension));
}

export function formatInstallerSize(bytes: number): string {
  if (bytes >= 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024 * 1024)).toFixed(1)} GB`;
  if (bytes >= 1024 * 1024) return `${Math.round(bytes / (1024 * 1024))} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}
