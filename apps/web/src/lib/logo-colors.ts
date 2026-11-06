/**
 * Color suggestions from an uploaded logo. Everything here is pure (no DOM) so
 * it runs under `node --test`; the Branding page reads the logo's pixels with
 * a canvas and hands the RGBA array to `extractLogoPalette`.
 */
import {
  brandCssVars,
  contrastRatio,
  darkSurfaces,
  oklchToRgb,
  parseHexColor,
  rgbToOklch,
  toHex,
  type Rgb,
} from "./brand-theme.ts";

export type Swatch = { hex: string; rgb: Rgb; weight: number };

export type LogoPalette = {
  /** Brand-worthy colors, most common first (weights sum to 1). */
  colors: Swatch[];
  /** Every opaque tone, white and gray included, for tile contrast checks. */
  tones: Swatch[];
  /** True when the logo has (almost) no saturated color, e.g. a black mark. */
  monochrome: boolean;
  /** Share of sampled pixels that were opaque. */
  opaqueRatio: number;
};

/** Pixels below this alpha are treated as transparent and ignored. */
export const MIN_ALPHA = 128;
/** OKLCH lightness above which a low-chroma pixel counts as near-white. */
export const NEAR_WHITE_L = 0.94;
/** OKLCH chroma below which a pixel counts as gray (black and white included). */
export const GRAY_CHROMA = 0.04;
/** If saturated pixels are under this share of the opaque ones, the logo is monochrome. */
export const MONOCHROME_SHARE = 0.08;

const MAX_BOXES = 8;
/** OKLab distance under which two cluster colors are merged. */
const MERGE_DISTANCE = 0.07;
/** Clusters smaller than this share are noise (anti-aliasing, tiny details). */
const MIN_CLUSTER_SHARE = 0.03;

type Bin = { r: number; g: number; b: number; count: number };

export function isNearWhite(rgb: Rgb) {
  const { l, c } = rgbToOklch(rgb);
  return l >= NEAR_WHITE_L && c < 0.06;
}

export function isGray(rgb: Rgb) {
  return rgbToOklch(rgb).c < GRAY_CHROMA;
}

/** 5-bit-per-channel histogram so clustering cost does not grow with image size. */
function histogram(pixels: ArrayLike<number>, keep: (rgb: Rgb) => boolean): Bin[] {
  const bins = new Map<number, Bin>();
  for (let i = 0; i + 3 < pixels.length; i += 4) {
    if (pixels[i + 3] < MIN_ALPHA) {
      continue;
    }
    const rgb = { r: pixels[i], g: pixels[i + 1], b: pixels[i + 2] };
    if (!keep(rgb)) {
      continue;
    }
    const key = ((rgb.r >> 3) << 10) | ((rgb.g >> 3) << 5) | (rgb.b >> 3);
    const bin = bins.get(key);
    if (bin) {
      bin.r += rgb.r;
      bin.g += rgb.g;
      bin.b += rgb.b;
      bin.count += 1;
    } else {
      bins.set(key, { r: rgb.r, g: rgb.g, b: rgb.b, count: 1 });
    }
  }
  // Sorted by key so the result never depends on Map insertion order.
  return [...bins.entries()].sort((a, b) => a[0] - b[0]).map(([, bin]) => bin);
}

type Channel = "r" | "g" | "b";

function mean(bins: Bin[]): Rgb & { count: number } {
  let r = 0;
  let g = 0;
  let b = 0;
  let count = 0;
  for (const bin of bins) {
    r += bin.r;
    g += bin.g;
    b += bin.b;
    count += bin.count;
  }
  return { r: r / count, g: g / count, b: b / count, count };
}

function channelRange(bins: Bin[], channel: Channel) {
  let min = 255;
  let max = 0;
  for (const bin of bins) {
    const value = bin[channel] / bin.count;
    min = Math.min(min, value);
    max = Math.max(max, value);
  }
  return max - min;
}

/** Median cut over histogram bins, weighted by pixel count. */
function medianCut(bins: Bin[], maxBoxes: number): Bin[][] {
  const boxes: Bin[][] = bins.length > 0 ? [bins] : [];
  while (boxes.length < maxBoxes) {
    let pick = -1;
    let pickScore = 0;
    let pickChannel: Channel = "r";
    boxes.forEach((box, index) => {
      if (box.length < 2) {
        return;
      }
      const population = box.reduce((sum, bin) => sum + bin.count, 0);
      for (const channel of ["r", "g", "b"] as const) {
        const score = channelRange(box, channel) * Math.sqrt(population);
        if (score > pickScore) {
          pick = index;
          pickScore = score;
          pickChannel = channel;
        }
      }
    });
    if (pick < 0 || pickScore < 8) {
      break;
    }
    const channel = pickChannel;
    const box = [...boxes[pick]].sort(
      (a, b) => a[channel] / a.count - b[channel] / b.count || a.r - b.r || a.g - b.g || a.b - b.b,
    );
    const total = box.reduce((sum, bin) => sum + bin.count, 0);
    let running = 0;
    let cut = 1;
    for (let i = 0; i < box.length - 1; i += 1) {
      running += box[i].count;
      cut = i + 1;
      if (running >= total / 2) {
        break;
      }
    }
    boxes.splice(pick, 1, box.slice(0, cut), box.slice(cut));
  }
  return boxes;
}

function oklabDistance(a: Rgb, b: Rgb) {
  const x = rgbToOklch(a);
  const y = rgbToOklch(b);
  const ax = x.c * Math.cos((x.h * Math.PI) / 180);
  const ay = x.c * Math.sin((x.h * Math.PI) / 180);
  const bx = y.c * Math.cos((y.h * Math.PI) / 180);
  const by = y.c * Math.sin((y.h * Math.PI) / 180);
  return Math.hypot(x.l - y.l, ax - bx, ay - by);
}

function cluster(pixels: ArrayLike<number>, keep: (rgb: Rgb) => boolean, maxColors: number): Swatch[] {
  const bins = histogram(pixels, keep);
  const centers = medianCut(bins, MAX_BOXES).map(mean);
  const merged: Array<Rgb & { count: number }> = [];
  for (const center of centers.sort((a, b) => b.count - a.count)) {
    const near = merged.find((m) => oklabDistance(m, center) < MERGE_DISTANCE);
    if (near) {
      const count = near.count + center.count;
      near.r = (near.r * near.count + center.r * center.count) / count;
      near.g = (near.g * near.count + center.g * center.count) / count;
      near.b = (near.b * near.count + center.b * center.count) / count;
      near.count = count;
    } else {
      merged.push({ ...center });
    }
  }
  const total = merged.reduce((sum, m) => sum + m.count, 0);
  const swatches = merged
    .map((m) => {
      const rgb = { r: Math.round(m.r), g: Math.round(m.g), b: Math.round(m.b) };
      return { hex: toHex(rgb), rgb, weight: m.count / total };
    })
    .filter((s) => s.weight >= MIN_CLUSTER_SHARE)
    .sort((a, b) => b.weight - a.weight || a.hex.localeCompare(b.hex))
    .slice(0, maxColors);
  const kept = swatches.reduce((sum, s) => sum + s.weight, 0);
  return swatches.map((s) => ({ ...s, weight: s.weight / kept }));
}

/**
 * Dominant colors of a logo from RGBA pixels (canvas `ImageData.data` layout).
 * Transparent pixels are skipped; near-white and gray pixels are skipped too
 * unless the logo has almost no color, in which case its grays are the palette.
 */
export function extractLogoPalette(pixels: ArrayLike<number>, maxColors = 5): LogoPalette {
  let opaque = 0;
  let colorful = 0;
  const sampled = Math.floor(pixels.length / 4);
  for (let i = 0; i + 3 < pixels.length; i += 4) {
    if (pixels[i + 3] < MIN_ALPHA) {
      continue;
    }
    opaque += 1;
    const rgb = { r: pixels[i], g: pixels[i + 1], b: pixels[i + 2] };
    if (!isGray(rgb) && !isNearWhite(rgb)) {
      colorful += 1;
    }
  }
  const opaqueRatio = sampled > 0 ? opaque / sampled : 0;
  if (opaque === 0) {
    return { colors: [], tones: [], monochrome: true, opaqueRatio };
  }
  const tones = cluster(pixels, () => true, 6);
  const monochrome = colorful / opaque < MONOCHROME_SHARE;
  let colors = monochrome
    ? cluster(pixels, (rgb) => !isNearWhite(rgb), maxColors)
    : cluster(pixels, (rgb) => !isGray(rgb) && !isNearWhite(rgb), maxColors);
  if (colors.length === 0) {
    // An all-white logo: its only tone is white.
    colors = tones.slice(0, maxColors);
  }
  return { colors, tones, monochrome, opaqueRatio };
}

const HUE_NAMES: Array<[number, string]> = [
  [40, "red"],
  [70, "orange"],
  [95, "amber"],
  [125, "yellow"],
  [170, "green"],
  [225, "teal"],
  [280, "blue"],
  [300, "indigo"],
  [335, "purple"],
  [361, "pink"],
];

export function colorName(rgb: Rgb) {
  const { l, c, h } = rgbToOklch(rgb);
  if (c < GRAY_CHROMA) {
    return l < 0.3 ? "black" : l > 0.9 ? "white" : "gray";
  }
  return HUE_NAMES.find(([limit]) => h < limit)?.[1] ?? "red";
}

/** WCAG checks behind the AA badge, all with the theme the app would render. */
export type SuggestionChecks = {
  /** Button text on the primary fill (same in light and dark mode). */
  primaryText: number;
  /** Text on the accent fill (sidebar brand mark, accent badges). */
  accentText: number;
  /** Accent brand name drawn on the primary sidebar. */
  accentOnPrimary: number;
  /** Focus ring on the light page. */
  ringOnLight: number;
  /** Focus ring on the accent-tinted dark page. */
  ringOnDarkTint: number;
};

export type PaletteSuggestion = {
  id: string;
  label: string;
  primary: string;
  accent: string;
  checks: SuggestionChecks;
  aa: boolean;
};

const WHITE: Rgb = { r: 255, g: 255, b: 255 };
const AA_TEXT = 4.5;
const AA_UI = 3;

export function suggestionChecks(primary: string, accent: string): SuggestionChecks | null {
  const vars = brandCssVars(primary, accent);
  const dark = darkSurfaces(accent);
  if (!vars || !dark) {
    return null;
  }
  const rgb = (hex: string) => parseHexColor(hex) as Rgb;
  return {
    primaryText: contrastRatio(rgb(vars["--primary"]), rgb(vars["--primary-foreground"])),
    accentText: contrastRatio(rgb(vars["--sidebar-primary"]), rgb(vars["--sidebar-primary-foreground"])),
    accentOnPrimary: contrastRatio(rgb(vars["--sidebar-primary"]), rgb(vars["--sidebar"])),
    ringOnLight: contrastRatio(rgb(vars["--ring"]), WHITE),
    ringOnDarkTint: contrastRatio(rgb(vars["--ring"]), rgb(dark["--background"])),
  };
}

export function passesAA(checks: SuggestionChecks) {
  return (
    checks.primaryText >= AA_TEXT &&
    checks.accentText >= AA_TEXT &&
    checks.accentOnPrimary >= AA_TEXT &&
    checks.ringOnLight >= AA_UI &&
    checks.ringOnDarkTint >= AA_UI
  );
}

/**
 * Snap a pair to what the theme would actually render: brandCssVars already
 * shifts lightness only as far as AA needs, so using its output as the saved
 * values makes the shown hex match the sidebar and buttons exactly.
 */
export function settlePair(primary: string, accent: string) {
  let p = primary;
  let a = accent;
  for (let round = 0; round < 3; round += 1) {
    const vars = brandCssVars(p, a);
    if (!vars) {
      return null;
    }
    const next = { p: vars["--primary"], a: vars["--sidebar-primary"] };
    if (next.p === p && next.a === a) {
      break;
    }
    p = next.p;
    a = next.a;
  }
  return { primary: p, accent: a };
}

/** A dark sidebar shade of a color's hue (presets are all deep tones). */
function deepShade(rgb: Rgb, lightness = 0.3, maxChroma = 0.09) {
  const { c, h } = rgbToOklch(rgb);
  return toHex(oklchToRgb({ l: lightness, c: Math.min(c, maxChroma), h }));
}

/** A near-neutral dark with a hint of the hue, for a quiet sidebar. */
function charcoal(rgb: Rgb | null) {
  const h = rgb ? rgbToOklch(rgb).h : 0;
  const c = rgb && !isGray(rgb) ? 0.015 : 0;
  return toHex(oklchToRgb({ l: 0.25, c, h }));
}

/** Most distinct-hue secondary color, if the logo has one. */
function secondColor(colors: Swatch[]) {
  const [first, ...rest] = colors;
  if (!first) {
    return null;
  }
  const base = rgbToOklch(first.rgb);
  let best: Swatch | null = null;
  let bestScore = 0;
  for (const swatch of rest) {
    const o = rgbToOklch(swatch.rgb);
    const hueGap = Math.min(Math.abs(o.h - base.h), 360 - Math.abs(o.h - base.h));
    const score = hueGap * Math.sqrt(swatch.weight) * (o.c >= GRAY_CHROMA ? 1 : 0.2);
    if (hueGap >= 25 && score > bestScore) {
      best = swatch;
      bestScore = score;
    }
  }
  return best;
}

const DEFAULT_AMBER = "#f59e0b";
const DEFAULT_BLUE = "#1d6fb8";

/** 3-4 primary/accent pairs from a logo palette, each AA-checked. */
export function paletteSuggestions(palette: LogoPalette, max = 4): PaletteSuggestion[] {
  const [main] = palette.colors;
  if (!main) {
    return [];
  }
  const name = colorName(main.rgb);
  const plans: Array<{ id: string; label: string; primary: string; accent: string }> = [];
  if (palette.monochrome) {
    const ink = charcoal(null);
    const tone = isNearWhite(main.rgb) ? "#71717a" : toHex(main.rgb);
    plans.push(
      { id: "mono", label: "Monochrome", primary: ink, accent: tone },
      { id: "mono-amber", label: "Ink + amber", primary: ink, accent: DEFAULT_AMBER },
      { id: "mono-blue", label: "Ink + blue", primary: ink, accent: DEFAULT_BLUE },
      { id: "graphite", label: "Graphite + gray", primary: toHex(oklchToRgb({ l: 0.36, c: 0, h: 0 })), accent: "#a1a1aa" },
    );
  } else {
    const second = secondColor(palette.colors);
    plans.push({ id: "deep", label: `Deep ${name}`, primary: deepShade(main.rgb), accent: main.hex });
    if (second) {
      plans.push({
        id: "two-tone",
        label: `${cap(name)} + ${colorName(second.rgb)}`,
        primary: deepShade(main.rgb, 0.27),
        accent: second.hex,
      });
      plans.push({
        id: "flip",
        label: `Deep ${colorName(second.rgb)} + ${name}`,
        primary: deepShade(second.rgb),
        accent: main.hex,
      });
    } else {
      plans.push({ id: "bold", label: `Bold ${name}`, primary: main.hex, accent: deepShade(main.rgb, 0.82, 0.08) });
    }
    plans.push({ id: "neutral", label: `Charcoal + ${name}`, primary: charcoal(main.rgb), accent: main.hex });
  }
  const out: PaletteSuggestion[] = [];
  for (const plan of plans) {
    const settled = settlePair(plan.primary, plan.accent);
    if (!settled) {
      continue;
    }
    if (out.some((s) => s.primary === settled.primary && s.accent === settled.accent)) {
      continue;
    }
    const checks = suggestionChecks(settled.primary, settled.accent);
    if (!checks) {
      continue;
    }
    out.push({ id: plan.id, label: plan.label, ...settled, checks, aa: passesAA(checks) });
    if (out.length >= max) {
      break;
    }
  }
  return out;
}

function cap(value: string) {
  return value.charAt(0).toUpperCase() + value.slice(1);
}

const LIGHT_TILE: Rgb = { r: 255, g: 255, b: 255 };
/** Matches the dark preview tile on the Branding page (`bg-zinc-900`). */
const DARK_TILE: Rgb = { r: 24, g: 24, b: 27 };
/** Below this weighted contrast the logo is hard to make out on a tile. */
const POOR_TILE_CONTRAST = 1.6;

/** Weighted contrast of a logo's tones on a tile color. */
export function logoContrastOn(tones: Swatch[], tile: Rgb) {
  return tones.reduce((sum, tone) => sum + Math.min(contrastRatio(tone.rgb, tile), 7) * tone.weight, 0);
}

/**
 * A logo background to suggest, or null when the logo already reads well.
 * With a saved background only that tile matters; with a transparent one the
 * logo must read on both the light and the dark page.
 */
export function suggestLogoBackground(tones: Swatch[], current: string | null): string | null {
  if (tones.length === 0) {
    return null;
  }
  const currentRgb = current ? parseHexColor(current) : null;
  const tiles = currentRgb ? [currentRgb] : [LIGHT_TILE, DARK_TILE];
  const worst = Math.min(...tiles.map((tile) => logoContrastOn(tones, tile)));
  if (worst >= POOR_TILE_CONTRAST) {
    return null;
  }
  const onLight = logoContrastOn(tones, LIGHT_TILE);
  const onDark = logoContrastOn(tones, DARK_TILE);
  const pick = onLight >= onDark ? "#ffffff" : "#18181b";
  return current && pick === toHex(currentRgb as Rgb) ? null : pick;
}
