import {
  APP_DIRECT_MAX_BYTES,
  DOWNLOAD_EXTENSIONS,
  DOWNLOAD_PLATFORM_LABELS,
  FILE_PURPOSE_MAX_BYTES,
  downloadExtensionOk,
  formatInstallerSize,
  type DownloadPlatform,
} from "@itam/shared";

/** Installers go straight to R2 (presigned), so they may be far larger than a Worker request. */
export const INSTALLER_MAX_BYTES = APP_DIRECT_MAX_BYTES;
/** Without direct uploads set up, installers go through the Worker and must fit its body limit. */
export const INSTALLER_WORKER_MAX_BYTES = FILE_PURPOSE_MAX_BYTES.app;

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
  ".apk": "application/octet-stream",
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

/** Upload progress, 0 to 1. */
export type UploadProgress = (fraction: number) => void;

/** PUTs a file with progress (fetch has no upload progress). */
function putWithProgress(url: string, file: File, headers: Record<string, string>, onProgress?: UploadProgress): Promise<void> {
  return new Promise((resolve, reject) => {
    const request = new XMLHttpRequest();
    request.open("PUT", url);
    for (const [name, value] of Object.entries(headers)) request.setRequestHeader(name, value);
    request.upload.onprogress = (event) => {
      if (event.lengthComputable) onProgress?.(event.loaded / event.total);
    };
    request.onload = () => (request.status >= 200 && request.status < 300 ? resolve() : reject(new Error(`Upload failed (${request.status}).`)));
    request.onerror = () => reject(new Error("Upload failed. Check the connection and the bucket's CORS policy."));
    request.send(file);
  });
}

async function readStorageId(response: Response): Promise<string> {
  if (!response.ok) {
    const body = (await response.json().catch(() => null)) as { message?: string } | null;
    throw new Error(body?.message ?? `Upload failed (${response.status}).`);
  }
  const body = (await response.json()) as { storageId?: string };
  if (!body.storageId) {
    throw new Error("Upload did not return a file id.");
  }
  return body.storageId;
}

/**
 * Sends the installer and returns the receipt the publish step takes. It goes
 * straight to R2 with a presigned PUT (`/files/direct`), then the Worker hashes
 * what arrived. When direct uploads are not set up, an installer that fits
 * the Worker's body limit goes through `/files/upload` instead.
 */
export async function postInstaller(platform: DownloadPlatform, file: File, uploadUrl: string, onProgress?: UploadProgress): Promise<string> {
  const contentType = installerContentType(platform, file);
  if (!contentType) {
    throw new Error(installerProblem(platform, file) ?? "That file is not an installer.");
  }
  const ticket = new URL(uploadUrl);
  const at = (path: string) => `${ticket.origin}${path}${ticket.search}`;
  const presign = await fetch(at("/files/direct"), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ contentType, size: file.size }),
  });
  if (presign.status === 503) {
    if (file.size > INSTALLER_WORKER_MAX_BYTES) {
      throw new Error(`Installers over ${formatInstallerSize(INSTALLER_WORKER_MAX_BYTES)} need direct uploads to R2, which are not set up yet.`);
    }
    const response = await fetch(uploadUrl, { method: "POST", headers: { "Content-Type": contentType }, body: file });
    onProgress?.(1);
    return await readStorageId(response);
  }
  if (!presign.ok) {
    const body = (await presign.json().catch(() => null)) as { message?: string } | null;
    throw new Error(body?.message ?? `Upload failed (${presign.status}).`);
  }
  const { url, headers } = (await presign.json()) as { url: string; headers: Record<string, string> };
  await putWithProgress(url, file, headers, onProgress);
  return await readStorageId(await fetch(at("/files/direct/complete"), { method: "POST" }));
}
