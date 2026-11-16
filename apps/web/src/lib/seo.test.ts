import assert from "node:assert/strict";
import test from "node:test";
import {
  absoluteUrl,
  breadcrumbJsonLd,
  buildMarketingHead,
  buildRobotsTxt,
  buildSitemapXml,
  isMarketingPath,
  MARKETING_LASTMOD,
  MARKETING_PAGES,
  normalizeOrigin,
  normalizePath,
  serializeJsonLd,
  shouldIndex,
} from "./seo.ts";

const ORIGIN = "https://nidus.sh";

test("every marketing page has a unique title and description of sensible length", () => {
  const titles = new Set<string>();
  const descriptions = new Set<string>();
  for (const page of MARKETING_PAGES) {
    assert.ok(!titles.has(page.title), `duplicate title ${page.title}`);
    assert.ok(!descriptions.has(page.description), `duplicate description on ${page.path}`);
    titles.add(page.title);
    descriptions.add(page.description);
    assert.ok(page.title.length <= 70, `${page.path} title is ${page.title.length} chars`);
    assert.ok(
      page.description.length >= 100 && page.description.length <= 175,
      `${page.path} description is ${page.description.length} chars`,
    );
    assert.equal(page.path, normalizePath(page.path), `${page.path} is not a clean path`);
  }
});

test("every parent exists so breadcrumbs end at home", () => {
  for (const page of MARKETING_PAGES) {
    if (page.parent) {
      assert.ok(isMarketingPath(page.parent), `${page.path} parent ${page.parent} missing`);
    }
  }
  const crumbs = breadcrumbJsonLd(ORIGIN, "/features/mobile-scanning");
  assert.deepEqual(
    crumbs.itemListElement.map((item) => item.item),
    ["https://nidus.sh/", "https://nidus.sh/features", "https://nidus.sh/features/mobile-scanning"],
  );
  assert.deepEqual(
    crumbs.itemListElement.map((item) => item.position),
    [1, 2, 3],
  );
});

test("paths and origins normalize", () => {
  assert.equal(normalizePath("/features/"), "/features");
  assert.equal(normalizePath("/pricing?x=1#a"), "/pricing");
  assert.equal(normalizePath(""), "/");
  assert.equal(normalizeOrigin("https://nidus.sh/"), "https://nidus.sh");
  assert.equal(normalizeOrigin("not a url"), "https://nidus.sh");
  assert.equal(normalizeOrigin(undefined), "https://nidus.sh");
  assert.equal(absoluteUrl(ORIGIN, "/"), "https://nidus.sh/");
  assert.equal(absoluteUrl("http://127.0.0.1:43123", "/about/"), "http://127.0.0.1:43123/about");
});

test("buildMarketingHead emits canonical, Open Graph, Twitter, and breadcrumbs", () => {
  const head = buildMarketingHead(ORIGIN, "/pricing");
  const byKey = (key: string) =>
    head.meta.find((meta) => meta.name === key || meta.property === key)?.content;
  assert.equal(head.meta.find((meta) => "title" in meta)?.title, "Pricing: plans and add-ons · Nidus");
  assert.equal(head.links[0]?.rel, "canonical");
  assert.equal(head.links[0]?.href, "https://nidus.sh/pricing");
  assert.equal(byKey("og:url"), "https://nidus.sh/pricing");
  assert.equal(byKey("og:image"), "https://nidus.sh/og-image.png");
  assert.equal(byKey("twitter:card"), "summary_large_image");
  assert.match(byKey("robots") ?? "", /^index, follow/);
  assert.equal(head.scripts.length, 1);
  assert.equal(JSON.parse(head.scripts[0]!.children)["@type"], "BreadcrumbList");
});

test("home has no breadcrumb and keeps extra JSON-LD", () => {
  const head = buildMarketingHead(ORIGIN, "/", [{ "@type": "Organization" }]);
  assert.equal(head.scripts.length, 1);
  assert.equal(JSON.parse(head.scripts[0]!.children)["@type"], "Organization");
  assert.throws(() => buildMarketingHead(ORIGIN, "/dashboard"));
});

test("JSON-LD serialization cannot close the script element", () => {
  const out = serializeJsonLd({ name: "</script><script>alert(1)</script>&" });
  assert.ok(!out.includes("<"));
  assert.ok(!out.includes(">"));
  assert.deepEqual(JSON.parse(out), { name: "</script><script>alert(1)</script>&" });
});

test("sitemap lists exactly the marketing pages with absolute URLs", () => {
  const xml = buildSitemapXml(ORIGIN, MARKETING_PAGES, "2026-11-03");
  assert.ok(xml.startsWith('<?xml version="1.0" encoding="UTF-8"?>'));
  const locs = [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((match) => match[1]);
  assert.deepEqual(locs, MARKETING_PAGES.map((page) => absoluteUrl(ORIGIN, page.path)));
  assert.equal((xml.match(/<lastmod>2026-11-03<\/lastmod>/g) ?? []).length, MARKETING_PAGES.length);
  assert.ok(!xml.includes("/platform"));
  assert.ok(!xml.includes("/sign-in"));
});

test("robots allows marketing on the apex and blocks everything elsewhere", () => {
  const apex = buildRobotsTxt(ORIGIN, true);
  assert.match(apex, /^User-agent: \*\nAllow: \//);
  assert.match(apex, /Disallow: \/platform\n/);
  assert.match(apex, /Disallow: \/dashboard\n/);
  assert.match(apex, /Sitemap: https:\/\/nidus\.sh\/sitemap\.xml/);
  for (const page of MARKETING_PAGES) {
    assert.ok(!apex.includes(`Disallow: ${page.path}\n`) || page.path === "/", `${page.path} is blocked`);
  }
  assert.equal(buildRobotsTxt(ORIGIN, false), "User-agent: *\nDisallow: /\n");
});

test("only apex marketing paths are indexable", () => {
  assert.equal(shouldIndex("apex", "/"), true);
  assert.equal(shouldIndex("apex", "/features/custody-audit/"), true);
  assert.equal(shouldIndex("apex", "/platform"), false);
  assert.equal(shouldIndex("apex", "/sign-in"), false);
  assert.equal(shouldIndex("apex", "/no-such-page"), false);
  assert.equal(shouldIndex("company", "/"), false);
  assert.equal(shouldIndex("company", "/pricing"), false);
  assert.equal(shouldIndex("platform", "/"), false);
});

test("sitemap gives every page a lastmod date", () => {
  const xml = buildSitemapXml(ORIGIN, MARKETING_PAGES, MARKETING_LASTMOD);
  assert.equal((xml.match(/<lastmod>\d{4}-\d{2}-\d{2}<\/lastmod>/g) ?? []).length, MARKETING_PAGES.length);
});

test("titles fit Google's search result display (about 60 characters)", () => {
  const long = MARKETING_PAGES.filter((page) => page.title.length > 60).map((page) => `${page.path} (${page.title.length})`);
  assert.deepEqual(long, []);
});
