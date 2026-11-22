import { DOWNLOAD_EXTENSIONS, DOWNLOAD_PLATFORM_LABELS, downloadExtensionOk, formatInstallerSize, type DownloadPlatform } from "@itam/shared";

export const INSTALLER_MAX_BYTES = 80 * 1024 * 1024;

/** Content type the Worker accepts for each installer extension. */
const TYPE_BY_EXTENSION: Record<string, string> = {
  ".dmg": "application/x-apple-diskimage",
  ".pkg": "application/octet-stream",
  ".zip": "application/zip",
  ".exe": "application/x-msdownload",
  ".msi": "application/x-msi",
  ".msix": "application/octet-stream",
  ".msixbundle": "application/octet-stream",
  ".tar.gz": "application/octet-stream",
  ".appimage": "application/octet-stream",
  ".deb": "application/octet-stream",
};

export function installerAccept(platform: DownloadPlatform): string {
  return DOWNLOAD_EXTENSIONS[platform].join(",");
}

/** The file's type for upload, from its extension, or null when it is not an installer. */
export function installerContentType(platform: DownloadPlatform, file: File): string | null {
  if (!downloadExtensionOk(platform, file.name)) {
    return null;
  }
  const extension = Object.keys(TYPE_BY_EXTENSION).find((ext) => file.name.toLowerCase().endsWith(ext));
  return extension ? TYPE_BY_EXTENSION[extension]! : "application/octet-stream";
}

/** A message when the file cannot be published, or null when it can. */
export function installerProblem(platform: DownloadPlatform, file: File): string | null {
  const label = DOWNLOAD_PLATFORM_LABELS[platform];
  if (!installerContentType(platform, file)) {
    return `${label} installers must be ${DOWNLOAD_EXTENSIONS[platform].join(", ")}.`;
  }
  if (file.size <= 0) {
    return "That file is empty.";
  }
  if (file.size > INSTALLER_MAX_BYTES) {
    return `That file is ${formatInstallerSize(file.size)}. The limit is ${formatInstallerSize(INSTALLER_MAX_BYTES)}.`;
  }
  return null;
}

/** Sends the installer to its one-time upload link; returns the receipt the publish step takes. */
export async function postInstaller(platform: DownloadPlatform, file: File, uploadUrl: string): Promise<string> {
  const contentType = installerContentType(platform, file);
  if (!contentType) {
    throw new Error(installerProblem(platform, file) ?? "That file is not an installer.");
  }
  const response = await fetch(uploadUrl, { method: "POST", headers: { "Content-Type": contentType }, body: file });
  if (!response.ok) {
    throw new Error(`Upload failed (${response.status}). ${await response.text().catch(() => "")}`.trim());
  }
  const body = (await response.json()) as { storageId?: string };
  if (!body.storageId) {
    throw new Error("Upload did not return a file id.");
  }
  return body.storageId;
}
