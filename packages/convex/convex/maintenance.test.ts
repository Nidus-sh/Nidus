import { handleFileRequest, type FileBucket } from "@itam/shared";
import { afterEach, describe, expect, test } from "vitest";
import { bootTwoCompanies, makeAsset } from "../test/kit";
import { api } from "./_generated/api";

const ORIGIN = "https://files.test";
const SECRET = "test-files-secret-0123456789abcdef0123456789";
const ENCRYPTION_KEY = Buffer.from(new Uint8Array(32).fill(7)).toString("base64url");

function memoryBucket(): FileBucket {
  const objects = new Map<string, ArrayBuffer>();
  return {
    head: async (key) => (objects.has(key) ? {} : null),
    get: async (key) => (objects.has(key) ? { body: new Blob([objects.get(key)!]).stream(), size: objects.get(key)!.byteLength } : null),
    put: async (key, value) => {
      objects.set(key, value);
      return {};
    },
    delete: async () => undefined,
    list: async () => ({ objects: [], truncated: false }),
  };
}

afterEach(() => {
  delete process.env.ITAM_FILES_ORIGIN;
  delete process.env.ITAM_FILES_SECRET;
});

describe("repairs", () => {
  test("a repair can set an unheld asset in repair and closing restores it", async () => {
    const { admin, viewer, other } = await bootTwoCompanies(["maintenance"]);
    const assetId = await makeAsset(admin, "REP-1");
    const { recordId } = await admin.mutation(api.maintenance.open, {
      assetId,
      kind: "repair",
      title: "Cracked screen",
      vendor: "Dell",
      markInRepair: true,
    });
    expect((await admin.query(api.assets.get, { assetId })).status).toBe("in_repair");
    await expect(viewer.mutation(api.maintenance.open, { assetId, kind: "repair", title: "x", markInRepair: false })).rejects.toThrow();
    expect((await viewer.query(api.maintenance.overview, {})).records.map((row) => row.assetTag)).toEqual(["REP-1"]);
    await expect(other.query(api.maintenance.forAsset, { assetId })).rejects.toThrow();

    await admin.mutation(api.maintenance.close, { recordId, outcome: "done", resolution: "Screen replaced", costMinor: 18900, currency: "usd" });
    expect((await admin.query(api.assets.get, { assetId })).status).toBe("in_stock");
    const history = await viewer.query(api.maintenance.forAsset, { assetId });
    expect(history.records[0]).toMatchObject({ status: "done", costMinor: 18900, currency: "USD", setInRepair: true });
    await expect(admin.mutation(api.maintenance.close, { recordId, outcome: "done" })).rejects.toThrow(/already closed/);
  });
});

describe("disposal", () => {
  test("retires the asset with wipe evidence and a certificate file; undo restores it", async () => {
    process.env.ITAM_FILES_ORIGIN = ORIGIN;
    process.env.ITAM_FILES_SECRET = SECRET;
    const { admin, tech, viewer } = await bootTwoCompanies(["maintenance"]);
    const assetId = await makeAsset(admin, "DSP-1");
    const { uploadUrl } = await admin.mutation(api.maintenance.generateCertificateUploadUrl, {});
    const bucket = memoryBucket();
    const uploaded = await handleFileRequest(
      new Request(uploadUrl, { method: "POST", headers: { "content-type": "application/pdf" }, body: "%PDF-1.7 cert" }),
      { bucket, secret: SECRET, encryptionKey: ENCRYPTION_KEY },
    );
    const { storageId } = (await uploaded.json()) as { storageId: string };

    await expect(
      admin.mutation(api.maintenance.dispose, { assetId, method: "recycled", disposedDay: "2026-11-01", wipeMethod: "none" }),
    ).rejects.toThrow(/without a data wipe/);
    await expect(
      tech.mutation(api.maintenance.dispose, { assetId, method: "recycled", disposedDay: "2026-11-01", wipeMethod: "nist_purge" }),
    ).rejects.toThrow();
    const { disposalId } = await admin.mutation(api.maintenance.dispose, {
      assetId,
      method: "recycled",
      disposedDay: "2026-11-01",
      vendor: "GreenCycle",
      wipeMethod: "nist_purge",
      wipeCertificateRef: "WIPE-778",
      ewasteCertificateRef: "EW-12",
      certificateStorageId: storageId,
      certificateFileName: "greencycle-cert.pdf",
    });
    expect((await admin.query(api.assets.get, { assetId })).status).toBe("retired");
    const seen = await viewer.query(api.maintenance.forAsset, { assetId });
    expect(seen.disposal).toMatchObject({ method: "recycled", wipeCertificateRef: "WIPE-778", certificateFileName: "greencycle-cert.pdf" });
    expect(seen.disposal!.certificateUrl).toMatch(/^https:\/\/files\.test\/files\/t\/.+\/invoice\//);
    await expect(
      admin.mutation(api.maintenance.dispose, { assetId, method: "resold", disposedDay: "2026-11-02", wipeMethod: "nist_clear" }),
    ).rejects.toThrow(/already has a disposal/);
    expect((await admin.query(api.maintenance.overview, {})).disposals).toHaveLength(1);

    await admin.mutation(api.maintenance.undoDisposal, { disposalId });
    expect((await admin.query(api.assets.get, { assetId })).status).toBe("in_stock");
  });
});
