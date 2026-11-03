import {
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
  labelQrSvg,
  labelSizePoints,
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
    expect(LABEL_SIZE_IDS).toEqual(["30334", "30336", "30252", "30347"]);
    expect(LABEL_SIZES["30334"]).toMatchObject({ widthIn: 2.25, heightIn: 1.25 });
    expect(LABEL_SIZES["30336"]).toMatchObject({ widthIn: 2.125, heightIn: 1 });
    expect(LABEL_SIZES["30252"]).toMatchObject({ widthIn: 3.5, heightIn: 1.125 });
    expect(LABEL_SIZES["30347"]).toMatchObject({ widthIn: 1.5, heightIn: 1 });
    expect(labelSizePoints("30334")).toEqual({ width: 162, height: 90 });
    expect(labelSizePoints("30252")).toEqual({ width: 252, height: 81 });
  });

  test("sets the @page size and returns points for each size", () => {
    for (const sizeId of LABEL_SIZE_IDS) {
      const sheet = buildLabelSheet({ labels: [{ payload: "TAG-1" }], sizeId });
      expect(sheet.ok).toBe(true);
      if (!sheet.ok) continue;
      const size = LABEL_SIZES[sizeId];
      expect(sheet.html).toContain(`@page { size: ${size.widthIn}in ${size.heightIn}in; margin: 0; }`);
      expect(sheet.widthPt).toBe(Math.round(size.widthIn * 72));
      expect(sheet.heightPt).toBe(Math.round(size.heightIn * 72));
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
