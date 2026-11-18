import { describe, expect, test } from "vitest";
import { cleanAppStoreUrl, downloadExtensionOk, formatInstallerSize, isAppStoreUrl } from "@itam/shared";

describe("App Store link", () => {
  test("only App Store product pages over https are accepted", () => {
    expect(isAppStoreUrl("https://apps.apple.com/app/nidus/id1234567890")).toBe(true);
    expect(isAppStoreUrl("http://apps.apple.com/app/nidus/id1234567890")).toBe(false);
    expect(isAppStoreUrl("https://apps.apple.com.evil.example/app/x")).toBe(false);
    expect(isAppStoreUrl("https://apps.apple.com/")).toBe(false);
    expect(isAppStoreUrl("not a url")).toBe(false);
  });

  test("an empty or foreign link is no link", () => {
    expect(cleanAppStoreUrl("   ")).toBeNull();
    expect(cleanAppStoreUrl(null)).toBeNull();
    expect(cleanAppStoreUrl("https://example.com/app")).toBeNull();
    expect(cleanAppStoreUrl(" https://apps.apple.com/app/nidus/id1 ")).toBe("https://apps.apple.com/app/nidus/id1");
  });
});

describe("installers", () => {
  test("each platform takes its own installer types only", () => {
    expect(downloadExtensionOk("mac", "Nidus-for-IT-1.14.dmg")).toBe(true);
    expect(downloadExtensionOk("mac", "Nidus.exe")).toBe(false);
    expect(downloadExtensionOk("windows", "Nidus-Setup.exe")).toBe(true);
    expect(downloadExtensionOk("windows", "Nidus.dmg")).toBe(false);
  });

  test("sizes read in MB for installers", () => {
    expect(formatInstallerSize(80 * 1024 * 1024)).toBe("80 MB");
    expect(formatInstallerSize(2 * 1024 * 1024 * 1024)).toBe("2.0 GB");
  });
});
