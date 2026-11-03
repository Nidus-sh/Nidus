import assert from "node:assert/strict";
import test from "node:test";
import {
  bytesToBase64,
  companyIconLinks,
  companyIconPath,
  DEFAULT_ICON_LINKS,
  faviconSource,
  faviconTileSvg,
  faviconVersion,
  iconPlan,
} from "./favicon.ts";

test("company icon paths encode the slug and carry the version and touch flag", () => {
  assert.equal(companyIconPath("acme"), "/company-icon/acme");
  assert.equal(companyIconPath("acme", { version: "abc" }), "/company-icon/acme?v=abc");
  assert.equal(companyIconPath("a b", { touch: true }), "/company-icon/a%20b?touch=1");
  assert.deepEqual(
    companyIconLinks("acme").map((link) => link.rel),
    ["icon", "apple-touch-icon"],
  );
});

test("favicon falls back to the logo only when allowed, then to the default", () => {
  assert.equal(faviconSource({ faviconUrl: "f", logoUrl: "l" }), "f");
  assert.equal(faviconSource({ faviconUrl: null, logoUrl: "l" }), "l");
  assert.equal(faviconSource({ faviconUrl: null, logoUrl: "l", faviconUseLogo: false }), null);
  assert.equal(faviconSource({ faviconUrl: null, logoUrl: null }), null);
  assert.equal(faviconSource(null), null);
});

test("version changes with every input that changes the icon", () => {
  const base = { faviconUrl: "f", logoUrl: "l", faviconBackgroundColor: null, faviconUseLogo: true };
  const versions = new Set([
    faviconVersion(base),
    faviconVersion({ ...base, faviconUrl: "g" }),
    faviconVersion({ ...base, logoUrl: "m" }),
    faviconVersion({ ...base, faviconBackgroundColor: "#ffffff" }),
    faviconVersion({ ...base, faviconUseLogo: false }),
  ]);
  assert.equal(versions.size, 5);
  assert.equal(faviconVersion(base), faviconVersion({ ...base }));
});

test("tile SVG pads the image and rejects unsafe input", () => {
  const svg = faviconTileSvg("data:image/png;base64,AAAA", "#FFFFFF");
  assert.ok(svg);
  assert.match(svg, /<rect width="64" height="64" rx="14" fill="#ffffff"\/>/);
  assert.match(svg, /<image x="8" y="8" width="48" height="48"/);
  assert.equal(faviconTileSvg("https://evil.example/x.png", "#ffffff"), null);
  assert.equal(faviconTileSvg('data:image/png;base64,"/><script>', "#ffffff"), null);
  assert.equal(faviconTileSvg("data:image/png;base64,AAAA", "red"), null);
});

test("base64 matches the platform encoder", () => {
  const bytes = new Uint8Array([0, 1, 2, 250, 251, 252, 253, 254, 255]);
  assert.equal(bytesToBase64(bytes), Buffer.from(bytes).toString("base64"));
  assert.equal(bytesToBase64(new Uint8Array(100_000).fill(7)), Buffer.alloc(100_000, 7).toString("base64"));
});

test("icon plan: default, redirect, tile, and PNG-only touch icons", () => {
  assert.deepEqual(iconPlan(null, false), { kind: "default", location: "/favicon.svg" });
  assert.deepEqual(iconPlan(null, true), { kind: "default", location: "/apple-touch-icon.png" });
  const png = { url: "https://x/png", contentType: "image/png", backgroundColor: null };
  assert.deepEqual(iconPlan(png, false), { kind: "redirect", location: "https://x/png" });
  assert.deepEqual(iconPlan(png, true), { kind: "redirect", location: "https://x/png" });
  const svg = { url: "https://x/svg", contentType: "image/svg+xml", backgroundColor: "#112233" };
  assert.deepEqual(iconPlan(svg, false), {
    kind: "tile",
    url: "https://x/svg",
    contentType: "image/svg+xml",
    backgroundColor: "#112233",
  });
  assert.deepEqual(iconPlan(svg, true), { kind: "default", location: "/apple-touch-icon.png" });
});

test("robots.txt never blocks the default or company icon paths", async () => {
  const { ROBOTS_DISALLOW } = await import("./seo.ts");
  const paths = [
    ...DEFAULT_ICON_LINKS.map((link) => link.href),
    "/site.webmanifest",
    "/android-chrome-192.png",
    "/android-chrome-512.png",
    companyIconPath("acme"),
  ];
  for (const path of paths) {
    assert.equal(
      ROBOTS_DISALLOW.some((rule) => path.startsWith(rule)),
      false,
      `${path} is disallowed`,
    );
  }
});
