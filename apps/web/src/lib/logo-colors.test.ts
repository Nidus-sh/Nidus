import assert from "node:assert/strict";
import test from "node:test";
import { contrastRatio, darkSurfaces, parseHexColor, type Rgb } from "./brand-theme.ts";
import {
  colorName,
  extractLogoPalette,
  isGray,
  isNearWhite,
  paletteSuggestions,
  settlePair,
  suggestLogoBackground,
  suggestionChecks,
} from "./logo-colors.ts";

type Fill = { rgb: Rgb; count: number; alpha?: number };

/** RGBA pixels (canvas layout) made of solid runs, interleaved so order does not matter. */
function pixels(fills: Fill[]) {
  const out: number[] = [];
  for (const fill of fills) {
    for (let i = 0; i < fill.count; i += 1) {
      out.push(fill.rgb.r, fill.rgb.g, fill.rgb.b, fill.alpha ?? 255);
    }
  }
  return new Uint8ClampedArray(out);
}

const hex = (value: string) => parseHexColor(value) as Rgb;
const BLUE = hex("#1d4ed8");
const ORANGE = hex("#f97316");
const RED = hex("#dc2626");
const WHITE = hex("#ffffff");
const BLACK = hex("#000000");

function near(a: Rgb, b: Rgb, tolerance = 12) {
  return Math.abs(a.r - b.r) <= tolerance && Math.abs(a.g - b.g) <= tolerance && Math.abs(a.b - b.b) <= tolerance;
}

test("a blue logo on white yields blue as the dominant color", () => {
  const palette = extractLogoPalette(pixels([{ rgb: WHITE, count: 600 }, { rgb: BLUE, count: 300 }]));
  assert.equal(palette.monochrome, false);
  assert.ok(palette.colors.length >= 1);
  assert.ok(near(palette.colors[0].rgb, BLUE), palette.colors[0].hex);
  assert.ok(palette.colors.every((c) => !isNearWhite(c.rgb)), "white is filtered");
});

test("transparent pixels are ignored entirely", () => {
  const palette = extractLogoPalette(
    pixels([{ rgb: RED, count: 900, alpha: 10 }, { rgb: BLUE, count: 100 }]),
  );
  assert.equal(palette.colors.length, 1);
  assert.ok(near(palette.colors[0].rgb, BLUE));
  assert.ok(Math.abs(palette.opaqueRatio - 0.1) < 1e-9);
});

test("multicolor logos keep colors ordered by area", () => {
  const palette = extractLogoPalette(
    pixels([
      { rgb: ORANGE, count: 500 },
      { rgb: RED, count: 50 },
      { rgb: BLUE, count: 250 },
      { rgb: hex("#6b7280"), count: 400 },
    ]),
  );
  assert.ok(near(palette.colors[0].rgb, ORANGE), palette.colors[0].hex);
  assert.ok(palette.colors.some((c) => near(c.rgb, BLUE)));
  assert.ok(palette.colors.every((c) => !isGray(c.rgb)), "gray text is filtered when the logo has color");
  const sum = palette.colors.reduce((s, c) => s + c.weight, 0);
  assert.ok(Math.abs(sum - 1) < 1e-9);
});

test("a black logo is monochrome and keeps its gray tones", () => {
  const palette = extractLogoPalette(pixels([{ rgb: WHITE, count: 700 }, { rgb: hex("#111111"), count: 300 }]));
  assert.equal(palette.monochrome, true);
  assert.ok(near(palette.colors[0].rgb, hex("#111111")));
  assert.equal(colorName(palette.colors[0].rgb), "black");
});

test("a few stray colored pixels do not make a black logo colorful", () => {
  const palette = extractLogoPalette(
    pixels([{ rgb: BLACK, count: 500 }, { rgb: RED, count: 10 }, { rgb: WHITE, count: 400 }]),
  );
  assert.equal(palette.monochrome, true);
});

test("an all-white logo still returns its tone", () => {
  const palette = extractLogoPalette(pixels([{ rgb: WHITE, count: 100 }, { rgb: BLACK, count: 100, alpha: 0 }]));
  assert.equal(palette.colors.length, 1);
  assert.ok(isNearWhite(palette.colors[0].rgb));
});

test("an empty or fully transparent image has no colors", () => {
  assert.deepEqual(extractLogoPalette(new Uint8ClampedArray(0)).colors, []);
  assert.deepEqual(extractLogoPalette(pixels([{ rgb: RED, count: 50, alpha: 0 }])).colors, []);
  assert.deepEqual(paletteSuggestions(extractLogoPalette(new Uint8ClampedArray(0))), []);
});

test("extraction is deterministic regardless of pixel order", () => {
  const fills: Fill[] = [
    { rgb: ORANGE, count: 300 },
    { rgb: BLUE, count: 200 },
    { rgb: hex("#16a34a"), count: 120 },
    { rgb: WHITE, count: 400 },
  ];
  const a = extractLogoPalette(pixels(fills));
  const b = extractLogoPalette(pixels([...fills].reverse()));
  assert.deepEqual(a, extractLogoPalette(pixels(fills)));
  assert.deepEqual(
    a.colors.map((c) => c.hex),
    b.colors.map((c) => c.hex),
  );
  assert.deepEqual(paletteSuggestions(a), paletteSuggestions(b));
});

test("gradients and anti-aliasing are clustered into a few colors", () => {
  const fills: Fill[] = [];
  for (let i = 0; i < 64; i += 1) {
    fills.push({ rgb: { r: 20 + i, g: 60 + i, b: 200 + Math.floor(i / 2) }, count: 10 });
  }
  const palette = extractLogoPalette(pixels(fills));
  assert.ok(palette.colors.length <= 3, `${palette.colors.length} colors`);
  assert.equal(colorName(palette.colors[0].rgb), "blue");
});

test("every suggestion passes AA, including the tinted dark page", () => {
  const logos = [
    pixels([{ rgb: WHITE, count: 600 }, { rgb: BLUE, count: 300 }]),
    pixels([{ rgb: ORANGE, count: 400 }, { rgb: RED, count: 200 }, { rgb: hex("#fde047"), count: 150 }]),
    pixels([{ rgb: hex("#111111"), count: 400 }]),
    pixels([{ rgb: hex("#fef08a"), count: 400 }]),
    pixels([{ rgb: hex("#22d3ee"), count: 400 }, { rgb: hex("#a3e635"), count: 300 }]),
  ];
  for (const logo of logos) {
    const suggestions = paletteSuggestions(extractLogoPalette(logo));
    assert.ok(suggestions.length >= 3 && suggestions.length <= 4, `${suggestions.length} suggestions`);
    for (const s of suggestions) {
      assert.ok(s.aa, `${s.label} ${s.primary}/${s.accent} ${JSON.stringify(s.checks)}`);
      assert.match(s.primary, /^#[0-9a-f]{6}$/);
      assert.match(s.accent, /^#[0-9a-f]{6}$/);
      const dark = darkSurfaces(s.accent);
      assert.ok(dark);
      // Body text on the tinted dark page stays readable.
      assert.ok(contrastRatio(hex(dark["--background"]), hex(dark["--foreground"])) >= 4.5);
    }
    const pairs = new Set(suggestions.map((s) => `${s.primary}/${s.accent}`));
    assert.equal(pairs.size, suggestions.length, "no duplicate pairs");
  }
});

test("a blue logo suggests blue-family pairs", () => {
  const suggestions = paletteSuggestions(extractLogoPalette(pixels([{ rgb: BLUE, count: 300 }])));
  assert.equal(suggestions[0].label, "Deep blue");
  assert.equal(colorName(hex(suggestions[0].primary)), "blue");
});

test("settlePair only nudges lightness as far as AA needs", () => {
  const ok = settlePair("#143531", "#1f8a7b");
  assert.deepEqual(ok, { primary: "#143531", accent: ok?.accent });
  // A pale yellow primary cannot carry white text; it is adjusted until text passes.
  const pale = settlePair("#fef08a", "#1d4ed8");
  assert.ok(pale);
  const checks = suggestionChecks(pale.primary, pale.accent);
  assert.ok(checks && checks.primaryText >= 4.5 && checks.accentOnPrimary >= 4.5);
  // Settling twice is a no-op.
  assert.deepEqual(settlePair(pale.primary, pale.accent), pale);
  assert.equal(settlePair("nope", "#000000"), null);
});

test("logo background: white logos get a dark tile, black logos a white tile", () => {
  const white = extractLogoPalette(pixels([{ rgb: WHITE, count: 300 }])).tones;
  const black = extractLogoPalette(pixels([{ rgb: hex("#0a0a0a"), count: 300 }])).tones;
  const blue = extractLogoPalette(pixels([{ rgb: BLUE, count: 300 }, { rgb: WHITE, count: 50 }])).tones;
  assert.equal(suggestLogoBackground(white, null), "#18181b");
  assert.equal(suggestLogoBackground(black, null), "#ffffff");
  assert.equal(suggestLogoBackground(black, "#ffffff"), null, "already on white");
  assert.equal(suggestLogoBackground(black, "#18181b"), "#ffffff");
  assert.equal(suggestLogoBackground(blue, null), null, "a mid blue reads on both tiles");
  assert.equal(suggestLogoBackground([], null), null);
});
