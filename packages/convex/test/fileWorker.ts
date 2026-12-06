import { handleFileRequest, signedFileUrl, type FileBucket, type FileObject } from "@itam/shared";
import { vi } from "vitest";

export const FILES_ORIGIN = "https://files.test";
export const FILES_SECRET = "test-files-secret-0123456789abcdef0123456789";
const ENCRYPTION_KEY = Buffer.from(new Uint8Array(32).fill(7)).toString("base64url");

/** In-memory stand-in for the Worker's R2 binding. */
export function fakeBucket() {
  const objects = new Map<string, { bytes: ArrayBuffer; contentType: string }>();
  const bucket: FileBucket = {
    head: async (key) => (objects.has(key) ? {} : null),
    get: async (key): Promise<FileObject | null> => {
      const found = objects.get(key);
      return found
        ? { body: new Blob([found.bytes]).stream(), size: found.bytes.byteLength, httpMetadata: { contentType: found.contentType } }
        : null;
    },
    put: async (key, value, options) => {
      if (options.onlyIf?.etagDoesNotMatch === "*" && objects.has(key)) return null;
      objects.set(key, { bytes: value, contentType: options.httpMetadata.contentType });
      return {};
    },
    delete: async (keys) => {
      for (const key of Array.isArray(keys) ? keys : [keys]) objects.delete(key);
    },
    list: async ({ prefix }) => ({
      objects: [...objects.keys()].filter((key) => key.startsWith(prefix)).map((key) => ({ key })),
      truncated: false,
    }),
  };
  return { bucket, objects };
}

/**
 * Points Convex file storage at a fake Worker (the real `handleFileRequest`
 * over an in-memory bucket). Requests to other hosts go to the `fetch` that
 * was in place before. Call it after any other `fetch` stub. `read` returns a
 * stored file decrypted, as a signed download would.
 */
export function useFakeFileWorker() {
  process.env.ITAM_FILES_ORIGIN = FILES_ORIGIN;
  process.env.ITAM_FILES_SECRET = FILES_SECRET;
  const { bucket, objects } = fakeBucket();
  const handle = (request: Request) => handleFileRequest(request, { bucket, secret: FILES_SECRET, encryptionKey: ENCRYPTION_KEY });
  const previous = globalThis.fetch;
  vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = input instanceof Request ? input.url : String(input);
    if (url.startsWith(`${FILES_ORIGIN}/files/`)) {
      return await handle(new Request(url, init));
    }
    return await previous(input, init);
  });
  return {
    objects,
    async read(fileKey: string) {
      const response = await handle(new Request(await signedFileUrl(FILES_ORIGIN, FILES_SECRET, fileKey)));
      if (!response.ok) throw new Error(`read ${response.status}`);
      return { bytes: new Uint8Array(await response.arrayBuffer()), type: response.headers.get("content-type") ?? "" };
    },
  };
}

export function clearFakeFileWorker() {
  delete process.env.ITAM_FILES_ORIGIN;
  delete process.env.ITAM_FILES_SECRET;
}
