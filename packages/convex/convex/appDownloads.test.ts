/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { describe, expect, test } from "vitest";
import {
  cleanAppStoreUrl,
  cleanReleaseUrl,
  downloadExtensionOk,
  downloadFileName,
  formatInstallerSize,
  isAppStoreUrl,
  newFileKey,
  releaseFileName,
  signFileReceipt,
  signedFileUrl,
  verifyFileRead,
} from "@itam/shared";
import { api, internal } from "./_generated/api";
import { totpCode } from "./lib/totp";
import schema from "./schema";

const modules = import.meta.glob([
  "./**/*.ts",
  "!./**/*.test.ts",
  "!./auth.ts",
  "!./auth.config.ts",
  "!./convex.config.ts",
  "!./http.ts",
  "!./entra.ts",
]);

const OPERATOR = "ops@nidus.example";
const FILES_SECRET = "test-files-secret-0123456789abcdef0123456789";
const ENV_KEYS = ["ITAM_LOCAL_DEV_BYPASS", "ITAM_PLATFORM_ADMIN_EMAIL", "SITE_URL", "ITAM_FILES_ORIGIN", "ITAM_FILES_SECRET"] as const;

async function withOperatorEnv(run: () => Promise<void>) {
  const saved = new Map<string, string | undefined>();
  for (const key of ENV_KEYS) saved.set(key, process.env[key]);
  try {
    delete process.env.ITAM_LOCAL_DEV_BYPASS;
    process.env.ITAM_PLATFORM_ADMIN_EMAIL = OPERATOR;
    process.env.SITE_URL = "http://127.0.0.1:43123";
    process.env.ITAM_FILES_ORIGIN = "https://files.test";
    process.env.ITAM_FILES_SECRET = FILES_SECRET;
    await run();
  } finally {
    for (const [key, value] of saved) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
}

async function setupOperator() {
  const t = convexTest(schema, modules);
  await t.mutation(api.authz.ensureSystemRoles, {});
  await t.mutation(api.platform.bootstrap, { email: OPERATOR, displayName: "Ops", bootstrapCode: "test-bootstrap-code-0123456789" });
  const operator = t.withIdentity({ subject: "op-1", email: OPERATOR, name: "Ops", sessionId: "sess-op-1" });
  await operator.mutation(api.platform.linkSession, {});
  const started = await operator.mutation(api.platform.beginTotpEnrollment, {});
  await operator.mutation(api.platform.confirmTotp, { code: await totpCode(started.secret, Date.now()) });
  return { t, operator };
}

async function fakeUploadReceipt(contentType = "application/zip") {
  const key = newFileKey("platform", "app");
  const receipt = await signFileReceipt(FILES_SECRET, {
    key,
    size: 120 * 1024 * 1024,
    sha256: "a".repeat(64),
    contentType,
  });
  return { key, receipt };
}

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
  test("installer links carry a signed file name, so a Windows download keeps .exe", async () => {
    const key = newFileKey("platform", "app");
    const now = Date.now();
    const url = new URL(await signedFileUrl("https://nidus.example", FILES_SECRET, key, now, "nidus-desktop-2.0.0-win-x64.exe"));
    const name = url.searchParams.get("name");
    expect(name).toBe("nidus-desktop-2.0.0-win-x64.exe");
    const check = (n: string | null) => verifyFileRead(FILES_SECRET, key, url.searchParams.get("sig")!, url.searchParams.get("exp"), now, n);
    expect(await check(name)).not.toBe(false);
    expect(await check("other.exe")).toBe(false);
    expect(await check(null)).toBe(false);
    // Only plain names; never quotes or paths that could break the header.
    expect(downloadFileName('a".exe')).toBeNull();
    expect(downloadFileName("../a.exe")).toBeNull();
    // Other files never get a name.
    const photo = new URL(await signedFileUrl("https://nidus.example", FILES_SECRET, newFileKey("t1", "photo"), now, "x.jpg"));
    expect(photo.searchParams.get("name")).toBeNull();
  });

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

  test("Linux takes archives and packages", () => {
    expect(downloadExtensionOk("linux", "nidus-desktop-0.1.1-linux-x86_64.tar.gz")).toBe(true);
    expect(downloadExtensionOk("linux", "Nidus.AppImage")).toBe(true);
    expect(downloadExtensionOk("linux", "Nidus.exe")).toBe(false);
  });
});

describe("GitHub release links", () => {
  test("only https GitHub release files are accepted", () => {
    const asset = "https://github.com/Nidus-sh/Nidus/releases/download/desktop-v0.1.1/nidus-desktop-0.1.1-linux-x86_64.tar.gz";
    expect(cleanReleaseUrl(` ${asset} `)).toBe(asset);
    expect(cleanReleaseUrl("http://github.com/Nidus-sh/Nidus/releases/download/v1/app.zip")).toBeNull();
    expect(cleanReleaseUrl("https://github.com.evil.example/Nidus-sh/Nidus/releases/download/v1/app.zip")).toBeNull();
    expect(cleanReleaseUrl("https://github.com/Nidus-sh/Nidus")).toBeNull();
    expect(cleanReleaseUrl("https://example.com/releases/download/v1/app.zip")).toBeNull();
  });

  test("the file name comes from the link", () => {
    expect(releaseFileName("https://github.com/Nidus-sh/Nidus/releases/download/desktop-v0.1.1/nidus%20app.tar.gz?x=1")).toBe("nidus app.tar.gz");
  });
});

describe("old installer cleanup", () => {
  test("publishing a newer build schedules deletion of superseded files for that platform only", async () => {
    await withOperatorEnv(async () => {
      const { t, operator } = await setupOperator();
      const mac1 = await fakeUploadReceipt("application/zip");
      const mac2 = await fakeUploadReceipt("application/zip");
      const win1 = await fakeUploadReceipt("application/x-msdownload");

      const firstMac = await operator.mutation(api.appDownloads.publish, {
        platform: "mac",
        version: "2.0.0",
        fileName: "nidus-desktop-2.0.0-mac-arm64.zip",
        upload: mac1.receipt,
      });
      const firstWin = await operator.mutation(api.appDownloads.publish, {
        platform: "windows",
        version: "2.0.0",
        fileName: "nidus-desktop-2.0.0-win-x64.exe",
        upload: win1.receipt,
      });

      const beforeSecond = Date.now();
      const secondMac = await operator.mutation(api.appDownloads.publish, {
        platform: "mac",
        version: "2.0.1",
        fileName: "nidus-desktop-2.0.1-mac-arm64.zip",
        upload: mac2.receipt,
      });

      const rows = await t.run(async (ctx) => ({
        mac1: await ctx.db.get(firstMac.id),
        mac2: await ctx.db.get(secondMac.id),
        win1: await ctx.db.get(firstWin.id),
        jobs: await ctx.db.system.query("_scheduled_functions").collect(),
      }));

      expect(rows.mac1?.fileKey).toBeUndefined();
      expect(rows.mac2?.fileKey).toBe(mac2.key);
      expect(rows.win1?.fileKey).toBe(win1.key);

      const deleteJobs = rows.jobs.filter((job) => job.name.includes("deleteObjects"));
      expect(deleteJobs).toHaveLength(1);
      expect(deleteJobs[0]!.args).toEqual([{ keys: [mac1.key], prefixes: [] }]);
      expect(deleteJobs[0]!.scheduledTime).toBeGreaterThanOrEqual(beforeSecond + 24 * 60 * 60 * 1000 - 1000);

      // History still shows both Mac builds.
      const view = await operator.query(api.appDownloads.operatorView, {});
      expect(view.releases.filter((r) => r.platform === "mac").map((r) => r.version)).toEqual(["2.0.1", "2.0.0"]);

      // Switching Windows to a GitHub link also schedules deletion of the previous uploaded Windows file.
      await operator.mutation(api.appDownloads.publishLink, {
        platform: "windows",
        version: "2.0.1",
        url: "https://github.com/Nidus-sh/Nidus/releases/download/desktop-v2.0.1/nidus-desktop-2.0.1-win-x64.exe",
      });

      const afterLink = await t.run(async (ctx) => ({
        win1: await ctx.db.get(firstWin.id),
        jobs: await ctx.db.system.query("_scheduled_functions").collect(),
      }));
      expect(afterLink.win1?.fileKey).toBeUndefined();
      const winDelete = afterLink.jobs.filter((job) => job.name.includes("deleteObjects"));
      expect(winDelete).toHaveLength(2);
      expect(winDelete[1]!.args).toEqual([{ keys: [win1.key], prefixes: [] }]);
    });
  });

  test("pruneOldFiles removes already-superseded files across platforms while keeping the latest", async () => {
    await withOperatorEnv(async () => {
      const { t } = await setupOperator();
      const oldMacKey = newFileKey("platform", "app");
      const newMacKey = newFileKey("platform", "app");
      const onlyLinuxKey = newFileKey("platform", "app");

      const ids = await t.run(async (ctx) => ({
        oldMac: await ctx.db.insert("appReleases", {
          platform: "mac",
          version: "1.24.0",
          fileKey: oldMacKey,
          fileName: "nidus-1.24.0.dmg",
          size: 100,
          sha256: "b".repeat(64),
          contentType: "application/x-apple-diskimage",
          publishedAt: 1000,
          publishedBy: OPERATOR,
        }),
        newMac: await ctx.db.insert("appReleases", {
          platform: "mac",
          version: "2.0.0",
          fileKey: newMacKey,
          fileName: "nidus-2.0.0.zip",
          size: 200,
          sha256: "c".repeat(64),
          contentType: "application/zip",
          publishedAt: 2000,
          publishedBy: OPERATOR,
        }),
        onlyLinux: await ctx.db.insert("appReleases", {
          platform: "linux",
          version: "2.0.0",
          fileKey: onlyLinuxKey,
          fileName: "nidus-2.0.0.AppImage",
          size: 300,
          sha256: "d".repeat(64),
          contentType: "application/octet-stream",
          publishedAt: 2000,
          publishedBy: OPERATOR,
        }),
      }));

      const result = await t.mutation(internal.appDownloads.pruneOldFiles, {});
      expect(result).toEqual({ deleted: 1 });

      const after = await t.run(async (ctx) => ({
        oldMac: await ctx.db.get(ids.oldMac),
        newMac: await ctx.db.get(ids.newMac),
        onlyLinux: await ctx.db.get(ids.onlyLinux),
        jobs: await ctx.db.system.query("_scheduled_functions").collect(),
      }));
      expect(after.oldMac?.fileKey).toBeUndefined();
      expect(after.newMac?.fileKey).toBe(newMacKey);
      expect(after.onlyLinux?.fileKey).toBe(onlyLinuxKey);
      const deleteJobs = after.jobs.filter((job) => job.name.includes("deleteObjects"));
      expect(deleteJobs).toHaveLength(1);
      expect(deleteJobs[0]!.args).toEqual([{ keys: [oldMacKey], prefixes: [] }]);
    });
  });
});
