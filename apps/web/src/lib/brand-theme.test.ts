import assert from "node:assert/strict";
import test from "node:test";
import {
  accentSuggestions,
  brandCssVars,
  contrastRatio,
  parseHexColor,
  readablePair,
  toHex,
} from "./brand-theme.ts";

const DEFAULT_PRIMARY = "#143531";
const DEFAULT_ACCENT = "#1f8a7b";

test("default theme colors keep their hue and clear WCAG AA", () => {
  const vars = brandCssVars(DEFAULT_PRIMARY, DEFAULT_ACCENT);
  assert.ok(vars);
  assert.equal(vars["--primary"].toLowerCase(), DEFAULT_PRIMARY);
  assert.equal(vars["--sidebar"].toLowerCase(), DEFAULT_PRIMARY);
  const primary = parseHexColor(vars["--primary"]);
  const primaryText = parseHexColor(vars["--primary-foreground"]);
  const accent = parseHexColor(vars["--sidebar-primary"]);
  const accentText = parseHexColor(vars["--sidebar-primary-foreground"]);
  assert.ok(primary && primaryText && accent && accentText);
  assert.ok(contrastRatio(primary, primaryText) >= 4.5);
  assert.ok(contrastRatio(accent, accentText) >= 4.5);
});

test("a light brand color uses dark text instead of the default light foreground", () => {
  const vars = brandCssVars("#f4f7f6", "#d7efe9");
  assert.ok(vars);
  const background = parseHexColor(vars["--primary"]);
  const foreground = parseHexColor(vars["--primary-foreground"]);
  assert.ok(background && foreground);
  assert.ok(foreground.r < 80);
  assert.ok(contrastRatio(background, foreground) >= 4.5);
});

test("a mid-gray brand color is shifted until text contrast holds", () => {
  const original = parseHexColor("#808080");
  assert.ok(original);
  const pair = readablePair(original);
  assert.ok(contrastRatio(pair.background, pair.foreground) >= 4.5);
  assert.notEqual(toHex(pair.background).toLowerCase(), "#808080");
});

test("invalid colors leave the default theme alone", () => {
  assert.equal(brandCssVars("teal", "#1f8a7b"), null);
  assert.equal(brandCssVars("#143531", "green"), null);
});
test("accent suggestions harmonize with and stay distinct from the primary", () => {
  const suggestions = accentSuggestions(DEFAULT_PRIMARY);
  assert.ok(suggestions);
  assert.equal(suggestions.length, 8);
  const primary = parseHexColor(DEFAULT_PRIMARY);
  assert.ok(primary);
  const primaryFill = readablePair(primary).background;
  const seen = new Set<string>();
  for (const suggestion of suggestions) {
    const rgb = parseHexColor(suggestion);
    assert.ok(rgb, suggestion);
    assert.notEqual(suggestion.toLowerCase(), DEFAULT_PRIMARY);
    assert.ok(!seen.has(suggestion), suggestion);
    seen.add(suggestion);
    const fill = readablePair(rgb).background;
    assert.ok(contrastRatio(fill, primaryFill) >= 2.5, suggestion);
  }
});

test("brand vars never repaint semantic or neutral surfaces", () => {
  const vars = brandCssVars("#ff0000", "#00ff00");
  assert.ok(vars);
  const keys = Object.keys(vars).sort();
  assert.deepEqual(keys, [
    "--primary",
    "--primary-foreground",
    "--ring",
    "--sidebar",
    "--sidebar-accent",
    "--sidebar-accent-foreground",
    "--sidebar-border",
    "--sidebar-foreground",
    "--sidebar-primary",
    "--sidebar-primary-foreground",
    "--sidebar-ring",
  ]);
});

test("sidebar brand text and focus rings stay visible for extreme colors", () => {
  const white = parseHexColor("#ffffff");
  const ink = parseHexColor("#121c1b");
  assert.ok(white && ink);
  const combos: Array<[string, string]> = [
    [DEFAULT_PRIMARY, DEFAULT_ACCENT],
    ["#ffffff", "#ffffff"],
    ["#000000", "#000000"],
    ["#143531", "#1d3557"],
    ["#f4f7f6", "#d7efe9"],
    ["#ffff00", "#ffff00"],
    ["#ff0000", "#00ff00"],
  ];
  for (const [primary, accent] of combos) {
    const vars = brandCssVars(primary, accent);
    assert.ok(vars, `${primary}/${accent}`);
    const sidebar = parseHexColor(vars["--sidebar"]);
    const sidebarPrimary = parseHexColor(vars["--sidebar-primary"]);
    const sidebarPrimaryText = parseHexColor(vars["--sidebar-primary-foreground"]);
    const sidebarAccent = parseHexColor(vars["--sidebar-accent"]);
    const sidebarAccentText = parseHexColor(vars["--sidebar-accent-foreground"]);
    const ring = parseHexColor(vars["--ring"]);
    const sidebarRing = parseHexColor(vars["--sidebar-ring"]);
    assert.ok(sidebar && sidebarPrimary && sidebarPrimaryText && sidebarAccent && sidebarAccentText && ring && sidebarRing);
    assert.ok(contrastRatio(sidebarPrimary, sidebar) >= 4.5, `sidebar-primary on sidebar ${primary}/${accent}`);
    assert.ok(contrastRatio(sidebarPrimary, sidebarPrimaryText) >= 4.5, `sidebar-primary fill ${primary}/${accent}`);
    assert.ok(contrastRatio(sidebarAccent, sidebarAccentText) >= 4.5, `sidebar-accent ${primary}/${accent}`);
    assert.ok(contrastRatio(ring, white) >= 3, `ring on light ${primary}/${accent}`);
    assert.ok(contrastRatio(ring, ink) >= 3, `ring on dark ${primary}/${accent}`);
    assert.ok(contrastRatio(sidebarRing, sidebar) >= 3, `sidebar-ring ${primary}/${accent}`);
  }
});

test("accent suggestions follow the primary hue and reject invalid input", () => {
  const pine = accentSuggestions(DEFAULT_PRIMARY);
  const navy = accentSuggestions("#1d3557");
  assert.ok(pine && navy);
  assert.equal(navy.length, 8);
  assert.notDeepEqual(navy, pine);
  assert.equal(accentSuggestions("not-a-color"), null);
});
