import {
  DEFAULT_LABEL_SIZE_ID,
  INITIAL_SCAN_GATE,
  COMPACT_CODE_MIN_PT,
  LABEL_COPIES_MAX,
  LABEL_SIZE_IDS,
  LABEL_SIZES,
  SCAN_BARCODE_TYPES,
  SCAN_REPEAT_GAP_MS,
  buildLabelSheet,
  escapeLabelText,
  gateScan,
  isSafeLabelPayload,
  compactCodePt,
  labelLayout,
  labelPageInches,
  labelQrModules,
  labelQrSvg,
  labelSizePoints,
  labelsPerPage,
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
  test("escapes names and brand text", () => {
    const sheet = buildLabelSheet({
      labels: [{ payload: "TAG-1", name: `<img src=x onerror="alert(1)"> & 'co'` }],
      brand: "Acme <script>",
    });
    expect(sheet.ok).toBe(true);
    if (!sheet.ok) return;
    expect(sheet.html).not.toContain("<img");
    expect(sheet.html).not.toContain("<script");
    expect(sheet.html).toContain("&lt;img src=x onerror=&quot;alert(1)&quot;&gt; &amp; &#39;co&#39;");
    expect(sheet.html).toContain("Acme &lt;script&gt;");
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
    expect(layout.qrIn + layout.gap + layout.textWidthIn + layout.pad * 2).toBeCloseTo(1);
  });

  test("QR modules stay printable at 300 dpi, up to the longest allowed payload", () => {
    expect(dotsPerModule("LAPTOP-0001")).toBeGreaterThanOrEqual(5);
    expect(dotsPerModule("SKU:USB-C-DOCK-01")).toBeGreaterThanOrEqual(4);
    expect(dotsPerModule("LOC:BLDG-A/FLOOR-2/ROOM-201")).toBeGreaterThanOrEqual(4);
    // Worst cases: 80 alphanumeric chars, and 80 chars that force byte mode.
    expect(dotsPerModule("A".repeat(80))).toBeGreaterThanOrEqual(MIN_DOTS_PER_MODULE);
    expect(dotsPerModule(`a.${"b".repeat(78)}`)).toBeGreaterThanOrEqual(MIN_DOTS_PER_MODULE);
  });

  test("puts two labels on each page, rotated into portrait columns", () => {
    const sheet = buildLabelSheet({
      labels: [
        { payload: "LAPTOP-0001", name: "MacBook Pro 14" },
        { payload: "LAPTOP-0002" },
        { payload: "LAPTOP-0003" },
      ],
      sizeId: "30333",
      brand: "People Inc",
    });
    expect(sheet.ok).toBe(true);
    if (!sheet.ok) return;
    expect(sheet.count).toBe(3);
    expect(sheet.pageCount).toBe(2);
    expect(sheet.html.match(/<div class="page">/g)?.length).toBe(2);
    expect(sheet.html.match(/<div class="slot">/g)?.length).toBe(4);
    expect(sheet.html.match(/<section class="label">/g)?.length).toBe(3);
    expect(sheet.html).toContain("@page { size: 1in 1in; margin: 0; }");
    expect(sheet.html).toContain("rotate(-90deg)");
    // Too small for the brand line; the name is a single clipped line.
    expect(sheet.html).not.toContain('class="brand"');
    expect(sheet.html).toContain("MacBook Pro 14");
  });

  test("copies fill both columns", () => {
    const sheet = buildLabelSheet({ labels: [{ payload: "A-1" }], sizeId: "30333", copies: 2 });
    expect(sheet.ok && sheet.count).toBe(2);
    expect(sheet.ok && sheet.pageCount).toBe(1);
  });

  test("code text shrinks to fit and never goes below the minimum", () => {
    const { textWidthIn } = labelLayout("30333");
    const short = compactCodePt("A-1", textWidthIn);
    const tag = compactCodePt("LAPTOP-0001", textWidthIn);
    const medium = compactCodePt("LOC:BLDG-A/ROOM-201", textWidthIn);
    const long = compactCodePt("X".repeat(80), textWidthIn);
    expect(short).toBe(8);
    expect(tag).toBeGreaterThanOrEqual(5);
    expect(medium).toBeLessThan(tag);
    expect(medium).toBeGreaterThanOrEqual(COMPACT_CODE_MIN_PT);
    expect(long).toBe(COMPACT_CODE_MIN_PT);
    // An 11-char tag fits on at most two lines at its size.
    const charsPerLine = (textWidthIn * 72) / (0.62 * tag);
    expect(Math.ceil(11 / charsPerLine)).toBeLessThanOrEqual(2);
  });

  test("other sizes keep one label per page and the brand line", () => {
    const sheet = buildLabelSheet({ labels: [{ payload: "A-1" }, { payload: "B-2" }], sizeId: "30336", brand: "Acme" });
    expect(sheet.ok && sheet.pageCount).toBe(2);
    expect(sheet.ok && sheet.html).toContain('class="brand"');
    expect(sheet.ok && sheet.html).not.toContain('class="slot"');
  });
});
