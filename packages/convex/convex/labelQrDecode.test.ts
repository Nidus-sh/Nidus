// @vitest-environment node
import { ASSET_TAG_MAX, LABEL_SIZE_IDS, assetLabelPayload, labelLayout, type LabelSizeId } from "@itam/shared";
import { encode } from "uqr";
import { describe, expect, test } from "vitest";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { prepareZXingModule, readBarcodes } from "zxing-wasm/reader";

// Load the reader's .wasm from node_modules instead of the jsDelivr CDN the
// package defaults to, so these tests run without network access.
const wasmPath = createRequire(import.meta.url).resolve("zxing-wasm/reader/zxing_reader.wasm");
const wasmBytes = readFileSync(wasmPath);
prepareZXingModule({
  overrides: {
    wasmBinary: wasmBytes.buffer.slice(wasmBytes.byteOffset, wasmBytes.byteOffset + wasmBytes.byteLength),
  },
  fireImmediately: true,
});

const DPI = 300; // LabelWriter 450/550 print head

/**
 * Rasterise the QR the way a 300 dpi head prints it: the label's QR box is
 * `qrIn * 300` whole dots and each dot takes the module under its centre, so
 * modules come out unevenly 4 or 5 dots wide, like a real print. A white
 * margin stands in for the rest of the label.
 */
function printAt300Dpi(payload: string, sizeId: LabelSizeId) {
  const layout = labelLayout(sizeId);
  const qr = encode(payload, { ecc: "M", border: layout.qrBorder });
  const dots = Math.floor(layout.qrIn * DPI);
  const margin = Math.round(layout.pad * DPI);
  const width = dots + margin * 2;
  const data = new Uint8ClampedArray(width * width * 4).fill(255);
  for (let y = 0; y < dots; y += 1) {
    for (let x = 0; x < dots; x += 1) {
      const dark = qr.data[Math.floor(((y + 0.5) * qr.size) / dots)][Math.floor(((x + 0.5) * qr.size) / dots)];
      if (!dark) continue;
      const i = ((y + margin) * width + x + margin) * 4;
      data[i] = 0;
      data[i + 1] = 0;
      data[i + 2] = 0;
    }
  }
  return { data, width, height: width, colorSpace: "srgb" as const };
}

async function decode(payload: string, sizeId: LabelSizeId) {
  const results = await readBarcodes(printAt300Dpi(payload, sizeId), { formats: ["QRCode"], tryHarder: false });
  return results.map((result) => result.text);
}

describe("label QR decodes when printed at 300 dpi", () => {
  test("30333 QR label: typical and worst-case payloads", async () => {
    for (const payload of [
      "LAPTOP-0001",
      "SKU:USB-C-DOCK-01",
      "LOC:BLDG-A/FLOOR-2/ROOM-201",
      "A".repeat(80),
      `a.${"b".repeat(78)}`,
    ]) {
      expect(await decode(payload, "30333")).toEqual([payload]);
    }
  });

  test("every other size decodes a typical tag", async () => {
    for (const sizeId of LABEL_SIZE_IDS) {
      expect(await decode("LAPTOP-0001", sizeId)).toEqual(["LAPTOP-0001"]);
    }
  });

  test("asset tags from Intune device names decode to exactly the tag", async () => {
    for (const tag of ["LT-KROFNRKAN", `LT-${"X".repeat(ASSET_TAG_MAX - 3)}`, `KIM-S.MAC/${"B_".repeat(15)}`]) {
      const payload = assetLabelPayload(tag);
      expect(payload).toBe(tag);
      for (const sizeId of LABEL_SIZE_IDS) {
        expect(await decode(payload, sizeId)).toEqual([tag]);
      }
    }
  });
});
