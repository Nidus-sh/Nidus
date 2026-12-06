import {
  ASSET_TAG_MAX,
  assetLabelPayload,
  DEFAULT_LABEL_SIZE_ID,
  INITIAL_SCAN_GATE,
  LABEL_COPIES_MAX,
  LABEL_SIZE_IDS,
  LABEL_SIZES,
  SCAN_BARCODE_TYPES,
  SCAN_REPEAT_GAP_MS,
  buildLabelSheet,
  escapeLabelText,
  gateScan,
  isSafeLabelPayload,
  labelLayout,
  labelPageInches,
  labelQrModules,
  labelQrSvg,
  labelSizePoints,
  labelsPerPage,
  isPairedLabelSize,
  labelSheetCounts,
  fitPairName,
  fitStandardName,
  labelText,
  labelTextEm,
  standardTextBoxPt,
  pairTextBoxPt,
  wrapLabelText,
  PAIR_NAME_LINES,
  PAIR_NAME_MAX_PT,
  PAIR_NAME_MIN_PT,
  locationLabelPayload,
  normalizeScanCode,
  stockLabelPayload,
} from "@itam/shared";
import { describe, expect, test } from "vitest";

describe("normalizeScanCode", () => {
  test("trims, uppercases, and strips control characters", () => {
    expect(normalizeScanCode("  laptop-0001\r\n")).toBe("LAPTOP-0001");
    expect(normalizeScanCode("01\u001d0123")).toBe("010123");
    expect(normalizeScanCode("\u0000\u0007abc\u007f")).toBe("ABC");
  });

  test("strips an AIM symbology prefix and wrapping quotes", () => {
    expect(normalizeScanCode("]Q1LOC:shelf-1")).toBe("LOC:SHELF-1");
    expect(normalizeScanCode("]C1sku:abc")).toBe("SKU:ABC");
    expect(normalizeScanCode('"tag-9"')).toBe("TAG-9");
  });

  test("canonicalizes LOC and SKU prefixes", () => {
    expect(normalizeScanCode("loc : room 101")).toBe("LOC:ROOM 101");
    expect(normalizeScanCode("Sku:  usb-c ")).toBe("SKU:USB-C");
    expect(normalizeScanCode(stockLabelPayload("abc"))).toBe("SKU:ABC");
    expect(normalizeScanCode(locationLabelPayload("a1"))).toBe("LOC:A1");
  });

  test("returns empty for unusable input", () => {
    expect(normalizeScanCode("")).toBe("");
    expect(normalizeScanCode("   \r\n")).toBe("");
    expect(normalizeScanCode("LOC:")).toBe("");
    expect(normalizeScanCode(undefined)).toBe("");
    expect(normalizeScanCode(42)).toBe("");
    expect(normalizeScanCode("x".repeat(81))).toBe("");
    expect(normalizeScanCode("x".repeat(80))).toBe("X".repeat(80));
  });

  test("asks the camera for the agreed barcode types", () => {
    expect([...SCAN_BARCODE_TYPES].sort()).toEqual(
      ["code128", "code39", "datamatrix", "ean13", "ean8", "pdf417", "qr", "upc_a", "upc_e"].sort(),
    );
  });
});

describe("gateScan", () => {
  test("accepts a new code, ignores it while held in view, accepts it after a gap", () => {
    let result = gateScan(INITIAL_SCAN_GATE, "tag-1", 1000);
    expect(result).toMatchObject({ accept: true, code: "TAG-1" });
    result = gateScan(result.state, "TAG-1", 1200);
    expect(result.accept).toBe(false);
    result = gateScan(result.state, "TAG-1", 1200 + SCAN_REPEAT_GAP_MS - 1);
    expect(result.accept).toBe(false);
    result = gateScan(result.state, "TAG-1", 1200 + SCAN_REPEAT_GAP_MS * 3);
    expect(result.accept).toBe(true);
  });

  test("accepts a different code right away and ignores empty codes", () => {
    const first = gateScan(INITIAL_SCAN_GATE, "A", 0);
    const second = gateScan(first.state, "B", 10);
    expect(second.accept).toBe(true);
    const empty = gateScan(second.state, "  ", 20);
    expect(empty.accept).toBe(false);
    expect(empty.state).toEqual(second.state);
  });

  test("a reset gate accepts the same code again", () => {
    const first = gateScan(INITIAL_SCAN_GATE, "A", 0);
    expect(gateScan(first.state, "A", 5).accept).toBe(false);
    expect(gateScan(INITIAL_SCAN_GATE, "A", 5).accept).toBe(true);
  });
});

describe("label sizes", () => {
  test("defines the Dymo sizes with exact dimensions", () => {
    expect(DEFAULT_LABEL_SIZE_ID).toBe("30334");
    expect(LABEL_SIZE_IDS).toEqual(["30334", "30336", "30252", "30347", "30333"]);
    expect(LABEL_SIZES["30334"]).toMatchObject({ widthIn: 2.25, heightIn: 1.25 });
    expect(LABEL_SIZES["30336"]).toMatchObject({ widthIn: 2.125, heightIn: 1 });
    expect(LABEL_SIZES["30252"]).toMatchObject({ widthIn: 3.5, heightIn: 1.125 });
    expect(LABEL_SIZES["30347"]).toMatchObject({ widthIn: 1.5, heightIn: 1 });
    expect(labelSizePoints("30334")).toEqual({ width: 162, height: 90 });
    expect(labelSizePoints("30252")).toEqual({ width: 252, height: 81 });
    // 30333: one label is 1" x 1/2" (25.4 x 12.7 mm); two sit across the
    // roll, so the driver page is the 1" x 1" pair.
    expect(LABEL_SIZES["30333"]).toMatchObject({ widthIn: 1, heightIn: 0.5, across: 2, compact: true });
    expect(LABEL_SIZES["30333"].widthIn * 25.4).toBeCloseTo(25.4);
    expect(LABEL_SIZES["30333"].heightIn * 25.4).toBeCloseTo(12.7);
    expect(labelsPerPage("30333")).toBe(2);
    expect(labelPageInches("30333")).toEqual({ widthIn: 1, heightIn: 1 });
    expect(labelSizePoints("30333")).toEqual({ width: 72, height: 72 });
    for (const sizeId of LABEL_SIZE_IDS.filter((id) => id !== "30333")) {
      expect(labelsPerPage(sizeId)).toBe(1);
    }
  });

  test("sets the @page size and returns points for each size", () => {
    for (const sizeId of LABEL_SIZE_IDS) {
      const sheet = buildLabelSheet({ labels: [{ payload: "TAG-1" }], sizeId });
      expect(sheet.ok).toBe(true);
      if (!sheet.ok) continue;
      const page = labelPageInches(sizeId);
      expect(sheet.html).toContain(`@page { size: ${page.widthIn}in ${page.heightIn}in; margin: 0; }`);
      expect(sheet.widthPt).toBe(Math.round(page.widthIn * 72));
      expect(sheet.heightPt).toBe(Math.round(page.heightIn * 72));
    }
  });

  test("falls back to the default size for an unknown id", () => {
    const sheet = buildLabelSheet({
      labels: [{ payload: "TAG-1" }],
      sizeId: "99999" as never,
    });
    expect(sheet.ok && sheet.sizeId).toBe("30334");
  });
});

describe("buildLabelSheet", () => {
  test("escapes names and never prints the brand", () => {
    const sheet = buildLabelSheet({
      labels: [{ payload: "TAG-1", name: `<img src=x onerror="alert(1)"> & 'co'` }],
      brand: "Acme <script>",
    });
    expect(sheet.ok).toBe(true);
    if (!sheet.ok) return;
    expect(sheet.html).not.toContain("<img");
    expect(sheet.html).not.toContain("<script");
    expect(sheet.html).toContain("&lt;img src=x onerror=&quot;alert(1)&quot;&gt; &amp; &#39;co&#39;");
    expect(sheet.html).not.toContain("Acme");
    expect(escapeLabelText(`<&>"'`)).toBe("&lt;&amp;&gt;&quot;&#39;");
  });

  test("rejects unsafe payloads and keeps the safe ones", () => {
    expect(isSafeLabelPayload("LOC:SHELF-1")).toBe(true);
    expect(isSafeLabelPayload("SKU:a.b_c/d")).toBe(true);
    for (const bad of ["", "has space", "<svg>", "x".repeat(81), "javascript:alert(1)'", "tag\n1", "ÜBER"]) {
      expect(isSafeLabelPayload(bad)).toBe(false);
      expect(labelQrSvg(bad)).toBeNull();
    }
    const sheet = buildLabelSheet({ labels: [{ payload: "<bad>" }, { payload: "GOOD-1" }] });
    expect(sheet.ok).toBe(true);
    if (!sheet.ok) return;
    expect(sheet.count).toBe(1);
    expect(sheet.rejected).toEqual(["<bad>"]);
    expect(sheet.html).not.toContain("<bad>");

    const none = buildLabelSheet({ labels: [{ payload: "no spaces allowed" }] });
    expect(none.ok).toBe(false);
  });

  test("prints copies of each label, one page per label, and clamps copies", () => {
    const sheet = buildLabelSheet({
      labels: [{ payload: "A-1" }, { payload: "B-2" }],
      copies: 3,
    });
    expect(sheet.ok && sheet.count).toBe(6);
    if (!sheet.ok) return;
    expect(sheet.html.match(/<section class="label">/g)?.length).toBe(6);
    expect(sheet.html.match(/<svg/g)?.length).toBe(6);
    const clamped = buildLabelSheet({ labels: [{ payload: "A-1" }], copies: 10_000 });
    expect(clamped.ok && clamped.count).toBe(LABEL_COPIES_MAX);
    const minimum = buildLabelSheet({ labels: [{ payload: "A-1" }], copies: 0 });
    expect(minimum.ok && minimum.count).toBe(1);
  });

  test("refuses an oversized sheet", () => {
    const labels = Array.from({ length: 20 }, (_, index) => ({ payload: `T-${index}` }));
    expect(buildLabelSheet({ labels, copies: 50 }).ok).toBe(false);
  });
});

describe("Dymo 30333 (2-up, 1\" x 1/2\")", () => {
  const DPI = 300; // LabelWriter 450/550 print head
  // 3 dots (0.254 mm) per module is the floor for a reliable phone scan of a
  // 300 dpi thermal print; typical tags should get comfortably more.
  const MIN_DOTS_PER_MODULE = 3;

  function dotsPerModule(payload: string) {
    const layout = labelLayout("30333");
    return (layout.qrIn * DPI) / labelQrModules(payload, layout.qrBorder);
  }

  test("QR fills the label height inside the margins", () => {
    const layout = labelLayout("30333");
    expect(layout.qrIn).toBeCloseTo(0.5 - 2 * layout.pad);
    expect(layout.qrIn * DPI).toBeGreaterThanOrEqual(125);
    expect(layout.pad).toBeGreaterThanOrEqual(0.03);
    expect(layout.qrBorder).toBe(2);
    expect(layout.textWidthIn).toBeGreaterThan(0.4);
    expect(layout.textEndPad).toBeGreaterThanOrEqual(0.07);
    expect(layout.qrIn + layout.gap + layout.textWidthIn + layout.pad + layout.textEndPad).toBeCloseTo(1);
  });

  test("QR modules stay printable at 300 dpi, up to the longest allowed payload", () => {
    expect(dotsPerModule("LAPTOP-0001")).toBeGreaterThanOrEqual(5);
    expect(dotsPerModule("SKU:USB-C-DOCK-01")).toBeGreaterThanOrEqual(4);
    expect(dotsPerModule("LOC:BLDG-A/FLOOR-2/ROOM-201")).toBeGreaterThanOrEqual(4);
    // Worst cases: 80 alphanumeric chars, and 80 chars that force byte mode.
    expect(dotsPerModule("A".repeat(80))).toBeGreaterThanOrEqual(MIN_DOTS_PER_MODULE);
    expect(dotsPerModule(`a.${"b".repeat(78)}`)).toBeGreaterThanOrEqual(MIN_DOTS_PER_MODULE);
  });

  test("an Intune device-name tag is the QR payload and stays printable", () => {
    // The QR holds exactly the asset tag (DECISIONS.md: the QR is the tag).
    expect(assetLabelPayload("LT-KROFNRKAN")).toBe("LT-KROFNRKAN");
    expect(assetLabelPayload(" lt-krofnrkan ")).toBe("LT-KROFNRKAN");
    expect(dotsPerModule(assetLabelPayload("LT-KROFNRKAN"))).toBeGreaterThanOrEqual(4);
    // Longest tag a person or Intune can produce (ASSET_TAG_MAX), byte mode too.
    const longest = `LT-${"X".repeat(ASSET_TAG_MAX - 3)}`;
    expect(longest).toHaveLength(ASSET_TAG_MAX);
    expect(dotsPerModule(assetLabelPayload(longest))).toBeGreaterThanOrEqual(MIN_DOTS_PER_MODULE);
    expect(dotsPerModule(`KIM-S.MAC/${"B_".repeat(15)}`)).toBeGreaterThanOrEqual(MIN_DOTS_PER_MODULE);
  });

  test("each page is one item: a QR label, then its name label, both rotated", () => {
    const sheet = buildLabelSheet({
      labels: [
        { payload: "LAPTOP-0001", name: "LT-KROFNRKAN" },
        { payload: "LAPTOP-0002" },
        { payload: "LAPTOP-0003", name: "Dell Latitude" },
      ],
      sizeId: "30333",
      brand: "People Inc",
    });
    expect(sheet.ok).toBe(true);
    if (!sheet.ok) return;
    expect(sheet.pageCount).toBe(3);
    expect(sheet.count).toBe(6);
    const pages = sheet.html.split('<div class="page">').slice(1);
    expect(pages).toHaveLength(3);
    for (const page of pages) {
      const kinds = [...page.matchAll(/data-kind="(\w+)"/g)].map((match) => match[1]);
      expect(kinds).toEqual(["qr", "name"]);
      const [qrHalf, nameHalf] = page.split('data-kind="name"');
      // The QR label is the QR alone; the name label has no QR.
      expect(qrHalf).toContain("<svg");
      expect(qrHalf).not.toContain('class="text"');
      expect(nameHalf).not.toContain("<svg");
      // Exactly one line of text per name label.
      expect(nameHalf.match(/class="name"/g)).toHaveLength(1);
    }
    // Named: the name only, never the tag.
    expect(textOf(pages[0])).toEqual(["LT-KROFNRKAN"]);
    expect(pages[0]).not.toContain("LAPTOP-0001");
    // No name: the tag stands in so the label is never blank.
    expect(textOf(pages[1])).toEqual(["LAPTOP-0002"]);
    expect(textOf(pages[2])).toEqual(["Dell Latitude"]);
    expect(sheet.html).toContain("@page { size: 1in 1in; margin: 0; }");
    // One rotation rule for every label, so both halves read the same way once peeled.
    expect(sheet.html.match(/rotate\(-90deg\)/g)).toHaveLength(1);
    expect(sheet.html).not.toContain("People Inc");
    expect(sheet.html).not.toMatch(/class="(code|brand|pair-code|pair-title)"/);
  });

  test("copies print whole pairs", () => {
    const one = buildLabelSheet({ labels: [{ payload: "A-1", name: "Mouse" }], sizeId: "30333", copies: 3 });
    expect(one.ok && one.pageCount).toBe(3);
    expect(one.ok && one.count).toBe(6);
    const two = buildLabelSheet({ labels: [{ payload: "A-1" }, { payload: "B-2" }], sizeId: "30333", copies: 2 });
    expect(two.ok).toBe(true);
    if (!two.ok) return;
    expect(textOf(two.html)).toEqual(["A-1", "A-1", "B-2", "B-2"]);
    expect(labelSheetCounts("30333", 2, 2)).toEqual({ pages: 4, labels: 8 });
    expect(labelSheetCounts("30334", 2, 2)).toEqual({ pages: 4, labels: 4 });
    expect(labelSheetCounts("30333", 1, 0)).toEqual({ pages: 1, labels: 2 });
    expect(isPairedLabelSize("30333")).toBe(true);
    expect(LABEL_SIZE_IDS.filter(isPairedLabelSize)).toEqual(["30333"]);
  });

  test("the name label fits the name in large type, up to three lines", () => {
    const box = pairTextBoxPt("30333");
    const fits = (name: string) => {
      const fit = fitPairName(name, "30333");
      expect(fit.lines.length).toBeGreaterThanOrEqual(1);
      expect(fit.lines.length).toBeLessThanOrEqual(PAIR_NAME_LINES);
      expect(fit.pt).toBeGreaterThanOrEqual(PAIR_NAME_MIN_PT);
      expect(fit.pt).toBeLessThanOrEqual(PAIR_NAME_MAX_PT);
      for (const line of fit.lines) {
        expect(labelTextEm(line) * fit.pt).toBeLessThanOrEqual(box.widthPt + 0.01);
      }
      expect(fit.lines.length * fit.pt * 1.08).toBeLessThanOrEqual(box.heightPt + 0.01);
      return fit;
    };
    const short = fits("Mouse");
    expect(short.pt).toBe(PAIR_NAME_MAX_PT);
    expect(short.lines).toEqual(["Mouse"]);
    // A typical Intune device name stays whole on one line.
    const device = fits("LT-KROFNRKAN");
    expect(device.lines).toEqual(["LT-KROFNRKAN"]);
    // 0.07in end margins leave 0.86in of line, so this is 6.75 pt.
    expect(device.pt).toBeGreaterThanOrEqual(6.5);
    const typical = fits("MacBook Pro 14");
    expect(typical.pt).toBeGreaterThanOrEqual(9);
    expect(typical.truncated).toBe(false);
    const longer = fits("Dell UltraSharp 27 4K USB-C Hub Monitor");
    expect(longer.truncated).toBe(false);
    expect(longer.pt).toBeGreaterThanOrEqual(6);
    const tooLong = fits("Lenovo ThinkPad X1 Carbon Gen 12 with the extended warranty and docking station bundle and more");
    expect(tooLong.truncated).toBe(true);
    expect(tooLong.lines).toHaveLength(PAIR_NAME_LINES);
    expect(tooLong.text.endsWith("…")).toBe(true);
    expect(tooLong.text.startsWith("Lenovo ThinkPad X1")).toBe(true);
    const oneWord = fits("Supercalifragilisticexpialidocious-Docking-Station");
    expect(oneWord.lines.length).toBeLessThanOrEqual(3);
  });

  test("the name label escapes text", () => {
    const sheet = buildLabelSheet({ labels: [{ payload: "A-1", name: '<b>"Tom & Jerry"</b>' }], sizeId: "30333" });
    expect(sheet.ok && sheet.html).toContain("&lt;b&gt;&quot;Tom &amp; Jerry&quot;&lt;/b&gt;");
    expect(sheet.ok && sheet.html).not.toContain("<b>");
  });

  test("word wrap keeps words whole and splits only overlong ones", () => {
    expect(wrapLabelText("MacBook Pro 14", labelTextEm("MacBook Pro"))).toEqual(["MacBook Pro", "14"]);
    expect(wrapLabelText("ABCDEFGHIJ", labelTextEm("ABCD"))).toEqual(["ABCD", "EFGH", "IJ"]);
    expect(wrapLabelText("", 4)).toEqual([]);
    const narrow = labelTextEm("KROFNRKAN");
    expect(wrapLabelText("LT-KROFNRKAN", narrow, "hyphens")).toEqual(["LT-", "KROFNRKAN"]);
    expect(wrapLabelText("LT-KROFNRKAN", narrow, "words")).toEqual(["LT-KROFNRKAN"]);
    // Capitals run wider than lowercase.
    expect(labelTextEm("LT-KROFNRKAN")).toBeGreaterThan(labelTextEm("lt-krofnrkan"));
  });
});

describe("every Dymo size prints only the QR and the name", () => {
  test("label text is the name, else the code, else the payload", () => {
    expect(labelText({ payload: "TAG-1", name: "  LT-KROFNRKAN  " })).toBe("LT-KROFNRKAN");
    expect(labelText({ payload: "TAG-1", name: "   " })).toBe("TAG-1");
    expect(labelText({ payload: "SKU:ABC", code: "ABC" })).toBe("ABC");
    expect(labelText({ payload: "LOC:SHELF-1" })).toBe("LOC:SHELF-1");
  });

  test("one-across sizes: one QR and one name line, no tag, code or brand", () => {
    for (const sizeId of LABEL_SIZE_IDS.filter((id) => !isPairedLabelSize(id))) {
      const sheet = buildLabelSheet({
        labels: [{ payload: "LAPTOP-0001", name: "LT-KROFNRKAN" }, { payload: "LAPTOP-0002" }],
        sizeId,
        brand: "Acme",
      });
      expect(sheet.ok).toBe(true);
      if (!sheet.ok) continue;
      expect(sheet.pageCount).toBe(2);
      expect(sheet.html).not.toContain('class="slot"');
      expect(sheet.html.match(/<svg/g)).toHaveLength(2);
      expect(textOf(sheet.html)).toEqual(["LT-KROFNRKAN", "LAPTOP-0002"]);
      expect(sheet.html).not.toContain("LAPTOP-0001");
      expect(sheet.html).not.toContain("Acme");
      expect(sheet.html).not.toMatch(/class="(code|brand|pair-code|pair-title)"/);
    }
  });

  test("one-across names fit beside the QR and keep a device name whole", () => {
    for (const sizeId of LABEL_SIZE_IDS.filter((id) => !isPairedLabelSize(id))) {
      const box = standardTextBoxPt(sizeId);
      for (const name of ["LT-KROFNRKAN", "MacBook Pro 14", "Dell UltraSharp 27 4K USB-C Hub Monitor", "x".repeat(120)]) {
        const fit = fitStandardName(name, sizeId);
        expect(fit.lines.length).toBeLessThanOrEqual(3);
        expect(fit.pt).toBeGreaterThanOrEqual(5.5);
        for (const line of fit.lines) {
          expect(labelTextEm(line) * fit.pt).toBeLessThanOrEqual(box.widthPt + 0.01);
        }
        expect(fit.lines.length * fit.pt * 1.08).toBeLessThanOrEqual(box.heightPt + 0.01);
      }
      const device = fitStandardName("LT-KROFNRKAN", sizeId);
      expect(device.truncated).toBe(false);
      if (sizeId === "30347") {
        // The narrowest text box beside a QR: it breaks after the hyphen,
        // where a browser would, rather than mid-word.
        expect(device.lines).toEqual(["LT-", "KROFNRKAN"]);
        expect(device.pt).toBeGreaterThanOrEqual(6);
      } else {
        expect(device.lines).toEqual(["LT-KROFNRKAN"]);
        expect(device.pt).toBeGreaterThanOrEqual(8);
      }
    }
  });
});

function textOf(html: string) {
  return [...html.matchAll(/<div class="name"[^>]*>([^<]+)</g)].map((match) => match[1]);
}
