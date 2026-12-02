import assert from "node:assert/strict";
import test from "node:test";
import {
  bytesToBase64,
  redirectMaxAge,
  companyIconLinks,
  companyIconPath,
  DEFAULT_ICON_LINKS,
  faviconSource,
  faviconTileSvg,
  faviconVersion,
  iconPlan,
  iconTileSvg,
  MANIFEST_ANY_TILE,
  manifestIconPlan,
  MASKABLE_TILE,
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
    "/manifest.webmanifest",
    "/sw.js",
    "/offline.html",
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

test("manifest icon tiles: 512px, transparent 'any', opaque maskable with a safe zone", () => {
  const any = iconTileSvg("data:image/png;base64,AAAA", null, MANIFEST_ANY_TILE, 512);
  assert.ok(any);
  assert.doesNotMatch(any, /<rect/);
  assert.match(any, /viewBox="0 0 512 512"/);
  const maskable = iconTileSvg("data:image/png;base64,AAAA", "#0E7490", MASKABLE_TILE, 512);
  assert.ok(maskable);
  assert.match(maskable, /<rect width="512" height="512" rx="0" fill="#0e7490"\/>/);
  // 22% padding keeps the logo inside the 80% maskable safe circle.
  assert.match(maskable, /<image x="113" y="113" width="286" height="286"/);
  assert.equal(iconTileSvg("https://evil.example/x.png", null, MASKABLE_TILE, 512), null);
  assert.equal(iconTileSvg("data:image/png;base64,AAAA", "url(#x)", MASKABLE_TILE, 512), null);
});

test("manifest icon plan: default PNGs without an icon, own background first, then the brand color", () => {
  assert.deepEqual(manifestIconPlan(null, "any", "#0e7490"), { kind: "default", location: "/android-chrome-512.png" });
  assert.deepEqual(manifestIconPlan(null, "maskable", "#0e7490"), { kind: "default", location: "/android-chrome-maskable-512.png" });
  assert.deepEqual(
    manifestIconPlan({ url: "https://x/doc.pdf", contentType: "application/pdf", backgroundColor: null }, "any", null),
    { kind: "default", location: "/android-chrome-512.png" },
  );
  const logo = { url: "https://storage.example/logo.png", contentType: "image/png", backgroundColor: null };
  const anyPlan = manifestIconPlan(logo, "any", "#0e7490");
  assert.equal(anyPlan.kind, "tile");
  assert.equal(anyPlan.kind === "tile" && anyPlan.backgroundColor, null);
  const maskPlan = manifestIconPlan(logo, "maskable", "#0E7490");
  assert.equal(maskPlan.kind === "tile" && maskPlan.backgroundColor, "#0e7490");
  const own = manifestIconPlan({ ...logo, backgroundColor: "#ffeedd" }, "maskable", "#0e7490");
  assert.equal(own.kind === "tile" && own.backgroundColor, "#ffeedd");
  const noBrand = manifestIconPlan(logo, "maskable", "not-a-color");
  assert.equal(noBrand.kind === "tile" && noBrand.backgroundColor, "#ffffff");
});

test("a redirect to an expiring file link is not cached past its expiry", () => {
  const now = 1_000_000_000_000;
  assert.equal(redirectMaxAge("https://nidus.sh/files/branding/a.png?sig=x", 86400, now), 86400);
  assert.equal(redirectMaxAge(`https://nidus.sh/files/k?exp=${now + 3_600_000}&sig=x`, 86400, now), 3540);
  assert.equal(redirectMaxAge(`https://nidus.sh/files/k?exp=${now + 30_000}&sig=x`, 86400, now), 0);
  assert.equal(redirectMaxAge(`https://nidus.sh/files/k?exp=${now - 1}&sig=x`, 300, now), 0);
  assert.equal(redirectMaxAge("/favicon.svg", 300, now), 300);
});
