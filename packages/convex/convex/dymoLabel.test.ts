// @vitest-environment node
import {
  DYMO_DPI,
  DYMO_PAPERS,
  LABEL_SIZE_IDS,
  dymoLabelXml,
  dymoPagePlans,
  dymoPageInches,
  dymoPrintParamsXml,
  parseDymoPrinters,
  type DymoPagePlan,
} from "@itam/shared";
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

/**
 * Rasterise a page plan's QR codes the way the canvas draws them, including
 * the -90 degree turn of 2-up columns: (lx, ly) on the label lands at
 * (x + ly, y - lx) on the page.
 */
function rasterQr(page: DymoPagePlan) {
  const width = Math.ceil(page.width);
  const height = Math.ceil(page.height);
  const data = new Uint8ClampedArray(width * height * 4).fill(255);
  let outside = 0;
  for (const slot of page.slots) {
    for (const op of slot.label.ops) {
      if (op.kind !== "qr") continue;
      op.matrix.forEach((row, r) =>
        row.forEach((dark, c) => {
          if (!dark) return;
          for (let dy = 0; dy < op.module; dy += 1) {
            for (let dx = 0; dx < op.module; dx += 1) {
              const lx = op.x + c * op.module + dx;
              const ly = op.y + r * op.module + dy;
              const px = slot.rotate === 0 ? slot.x + lx : slot.x + ly;
              const py = slot.rotate === 0 ? slot.y + ly : slot.y - lx - 1;
              if (px < 0 || py < 0 || px >= width || py >= height) {
                outside += 1;
                continue;
              }
              const i = (py * width + px) * 4;
              data[i] = 0;
              data[i + 1] = 0;
              data[i + 2] = 0;
            }
          }
        }),
      );
    }
  }
  return { image: { data, width, height, colorSpace: "srgb" as const }, outside };
}

describe("DYMO direct print", () => {
  test("every size's page plan decodes and stays on the page", async () => {
    for (const sizeId of LABEL_SIZE_IDS) {
      for (const payload of ["LAPTOP-0001", "A".repeat(80)]) {
        const plan = dymoPagePlans({ labels: [{ payload, name: "LT-KROFNRKAN" }], sizeId, copies: 3 });
        expect(plan.ok).toBe(true);
        if (!plan.ok) continue;
        expect(plan.pages).toHaveLength(1);
        const page = plan.pages[0]!;
        expect(page.copies).toBe(3);
        const inches = dymoPageInches(sizeId);
        expect(page.width).toBeCloseTo(inches.widthIn * DYMO_DPI);
        expect(page.height).toBeCloseTo(inches.heightIn * DYMO_DPI);
        for (const slot of page.slots) {
          for (const op of slot.label.ops) {
            if (op.kind === "qr") expect(op.module).toBeGreaterThanOrEqual(3);
          }
        }
        const { image, outside } = rasterQr(page);
        expect(outside).toBe(0);
        const results = await readBarcodes(image, { formats: ["QRCode"], tryHarder: false });
        expect(results.map((result) => result.text)).toEqual([payload]);
      }
    }
  });

  test("30333 sends one QR + name pair per item; copies go to DYMO", () => {
    const plan = dymoPagePlans({
      labels: [
        { payload: "A-1", name: "One" },
        { payload: "A-2", name: "Two" },
      ],
      sizeId: "30333",
      copies: 2,
    });
    expect(plan.ok && plan.pages.length).toBe(2);
    if (!plan.ok) return;
    expect(plan.labelCount).toBe(8);
    const [qrLabel, nameLabel] = plan.pages[0]!.slots;
    expect(qrLabel?.label.ops.map((op) => op.kind)).toEqual(["qr"]);
    expect(nameLabel?.label.ops.map((op) => op.kind)).toEqual(["text"]);
    // Landscape pair: QR label on top, name label below, neither rotated.
    expect(qrLabel).toMatchObject({ x: 0, y: 0, rotate: 0 });
    expect(nameLabel).toMatchObject({ x: 0, rotate: 0 });
    expect(nameLabel?.y).toBeCloseTo(0.5 * DYMO_DPI);
    expect(plan.pages[0]!.width).toBeCloseTo(DYMO_DPI);
    expect(plan.pages[0]!.height).toBeCloseTo(DYMO_DPI);
  });

  test("30333 uses DYMO's own paper id, two-label outline, and Landscape", () => {
    const xml = dymoLabelXml("30333", "AAAA");
    expect(xml).toContain("<Id>Small30333</Id>");
    expect(xml).toContain("<PaperOrientation>Landscape</PaperOrientation>");
    expect(xml).toContain(
      '<Path><RoundRectangle X="0" Y="0" Width="720" Height="1440" Rx="180" Ry="180" /><RoundRectangle X="720" Y="0" Width="720" Height="1440" Rx="180" Ry="180" /></Path>',
    );
    expect(xml).toContain('<Bounds X="0" Y="0" Width="1440" Height="1440" />');
    expect(dymoLabelXml("30334", "AAAA")).toContain("<Id>Small30334</Id>");
    expect(dymoLabelXml("30347", "AAAA")).toContain("<Id>Small30347</Id>");
  });

  test("rejects unsafe payloads and over-limit jobs like the sheet does", () => {
    const plan = dymoPagePlans({ labels: [{ payload: "ok-1" }, { payload: "<bad>" }], sizeId: "30334" });
    expect(plan.ok && plan.rejected).toEqual(["<bad>"]);
    expect(dymoPagePlans({ labels: [{ payload: "<bad>" }], sizeId: "30334" }).ok).toBe(false);
    const many = Array.from({ length: 11 }, (_, i) => ({ payload: `T-${i}` }));
    expect(dymoPagePlans({ labels: many, sizeId: "30334", copies: 50 }).ok).toBe(false);
  });

  test("label XML names the driver paper and places the image 1:1", () => {
    const xml = dymoLabelXml("30252", "iVBORw0KGgo=");
    expect(xml).toContain("<PaperName>30252 Address</PaperName>");
    expect(xml).toContain("<PaperOrientation>Landscape</PaperOrientation>");
    expect(xml).toContain('<RoundRectangle X="0" Y="0" Width="1581" Height="5040"');
    expect(xml).toContain('<Bounds X="0" Y="0" Width="5040" Height="1620" />');
    expect(xml).toContain("<Image>iVBORw0KGgo=</Image>");

    const wide = dymoLabelXml("30334", "AAAA");
    expect(wide).toContain("<PaperOrientation>Portrait</PaperOrientation>");
    expect(wide).toContain('<RoundRectangle X="0" Y="0" Width="3240" Height="1800"');
    expect(dymoLabelXml("30333", "AAAA")).toContain("<PaperName>30333 1/2 in x 1 in (2 up)</PaperName>");
    for (const sizeId of LABEL_SIZE_IDS) {
      expect(dymoLabelXml(sizeId, "AAAA")).toContain(`<PaperName>${DYMO_PAPERS[sizeId].paperName}</PaperName>`);
    }
    expect(() => dymoLabelXml("30252", "</Image><x>")).toThrow();
  });

  test("print params set copies, graphics quality and the Twin Turbo roll", () => {
    expect(dymoPrintParamsXml({ copies: 3, jobTitle: "A&B", roll: "Right" })).toBe(
      "<LabelWriterPrintParams><Copies>3</Copies><JobTitle>A&amp;B</JobTitle><PrintQuality>BarcodeAndGraphics</PrintQuality><TwinTurboRoll>Right</TwinTurboRoll></LabelWriterPrintParams>",
    );
    expect(dymoPrintParamsXml({ copies: 999, roll: "Auto" })).toBe(
      "<LabelWriterPrintParams><Copies>50</Copies><PrintQuality>BarcodeAndGraphics</PrintQuality></LabelWriterPrintParams>",
    );
  });

  test("reads LabelWriters from GetPrinters and skips tape printers", () => {
    const xml = `<Printers>
      <LabelWriterPrinter><Name>DYMO LabelWriter 450 Twin Turbo</Name><ModelName>DYMO LabelWriter 450 Twin Turbo</ModelName><IsConnected>True</IsConnected><IsLocal>True</IsLocal><IsTwinTurbo>True</IsTwinTurbo></LabelWriterPrinter>
      <LabelWriterPrinter><Name>Front &amp; Back</Name><ModelName>DYMO LabelWriter 550</ModelName><IsConnected>False</IsConnected><IsLocal>True</IsLocal><IsTwinTurbo>False</IsTwinTurbo></LabelWriterPrinter>
      <TapePrinter><Name>LabelManager</Name><IsConnected>True</IsConnected></TapePrinter>
    </Printers>`;
    expect(parseDymoPrinters(xml)).toEqual([
      { name: "DYMO LabelWriter 450 Twin Turbo", modelName: "DYMO LabelWriter 450 Twin Turbo", isConnected: true, isLocal: true, isTwinTurbo: true },
      { name: "Front & Back", modelName: "DYMO LabelWriter 550", isConnected: false, isLocal: true, isTwinTurbo: false },
    ]);
    expect(parseDymoPrinters("")).toEqual([]);
  });
});
