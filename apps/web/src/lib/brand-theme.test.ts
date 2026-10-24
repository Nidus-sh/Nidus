import assert from "node:assert/strict";
import test from "node:test";
import {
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
