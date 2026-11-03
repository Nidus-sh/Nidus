import { scanValueForField } from "@itam/shared";
import { describe, expect, test } from "vitest";

describe("scanValueForField (move screen scan buttons)", () => {
  test("unwraps SKU: and LOC: labels for their own field", () => {
    expect(scanValueForField("sku: cable-hdmi", "sku")).toEqual({ ok: true, value: "CABLE-HDMI" });
    expect(scanValueForField("LOC:BIN-A", "location")).toEqual({ ok: true, value: "BIN-A" });
    expect(scanValueForField("]C1lt-0042", "assetTag")).toEqual({ ok: true, value: "LT-0042" });
    expect(scanValueForField("bin-a", "location")).toEqual({ ok: true, value: "BIN-A" });
    expect(scanValueForField("cable-hdmi", "sku")).toEqual({ ok: true, value: "CABLE-HDMI" });
  });

  test("refuses a label meant for another field, and unreadable codes", () => {
    expect(scanValueForField("LOC:BIN-A", "sku").ok).toBe(false);
    expect(scanValueForField("SKU:X", "location").ok).toBe(false);
    expect(scanValueForField("LOC:BIN-A", "assetTag").ok).toBe(false);
    expect(scanValueForField("SKU:X", "assetTag").ok).toBe(false);
    expect(scanValueForField("   ", "sku").ok).toBe(false);
    expect(scanValueForField("LOC:", "location").ok).toBe(false);
  });
});
