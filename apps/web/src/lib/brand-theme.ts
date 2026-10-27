export type Rgb = { r: number; g: number; b: number };

const WHITE: Rgb = { r: 255, g: 255, b: 255 };
const INK: Rgb = { r: 18, g: 28, b: 27 };
const MIN_CONTRAST = 4.5;

export function parseHexColor(input: string): Rgb | null {
  const match = /^#?([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.exec(input.trim());
  if (!match) {
    return null;
  }
  const hex =
    match[1].length === 3
      ? match[1]
          .split("")
          .map((channel) => channel + channel)
          .join("")
      : match[1];
  return {
    r: Number.parseInt(hex.slice(0, 2), 16),
    g: Number.parseInt(hex.slice(2, 4), 16),
    b: Number.parseInt(hex.slice(4, 6), 16),
  };
}

export function toHex(rgb: Rgb) {
  const channel = (value: number) =>
    Math.max(0, Math.min(255, Math.round(value)))
      .toString(16)
      .padStart(2, "0");
  return `#${channel(rgb.r)}${channel(rgb.g)}${channel(rgb.b)}`;
}

function srgbToLinear(channel: number) {
  const value = channel / 255;
  return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
}

export function relativeLuminance(rgb: Rgb) {
  return 0.2126 * srgbToLinear(rgb.r) + 0.7152 * srgbToLinear(rgb.g) + 0.0722 * srgbToLinear(rgb.b);
}

export function contrastRatio(background: Rgb, foreground: Rgb) {
  const lighter = relativeLuminance(background);
  const darker = relativeLuminance(foreground);
  const [high, low] = lighter > darker ? [lighter, darker] : [darker, lighter];
  return (high + 0.05) / (low + 0.05);
}

export function contrastingForeground(background: Rgb) {
  return contrastRatio(background, WHITE) >= contrastRatio(background, INK) ? WHITE : INK;
}

function mix(from: Rgb, toward: Rgb, amount: number): Rgb {
  return {
    r: from.r + (toward.r - from.r) * amount,
    g: from.g + (toward.g - from.g) * amount,
    b: from.b + (toward.b - from.b) * amount,
  };
}

/** Shift lightness only as far as needed so text on this fill meets WCAG AA. */
export function readablePair(background: Rgb) {
  let fill = background;
  let foreground = contrastingForeground(fill);
  if (contrastRatio(fill, foreground) >= MIN_CONTRAST) {
    return { background: fill, foreground };
  }
  const toward = foreground === WHITE ? { r: 0, g: 0, b: 0 } : WHITE;
  for (let step = 1; step <= 24; step += 1) {
    fill = mix(background, toward, step / 24);
    foreground = contrastingForeground(fill);
    if (contrastRatio(fill, foreground) >= MIN_CONTRAST) {
      return { background: fill, foreground };
    }
  }
  return { background: fill, foreground };
}

const BLACK: Rgb = { r: 0, g: 0, b: 0 };
const MIN_RING_CONTRAST = 3;

/** Shift a fill away from one background until it clears `min` contrast. */
function ensureOnBackground(fill: Rgb, background: Rgb, min: number): Rgb {
  if (contrastRatio(fill, background) >= min) {
    return fill;
  }
  const toward =
    relativeLuminance(background) > 0.18 ? BLACK : WHITE;
  const target = min + 0.25;
  let shifted = fill;
  for (let step = 1; step <= 48; step += 1) {
    shifted = mix(fill, toward, step / 48);
    if (contrastRatio(shifted, background) >= target) {
      return shifted;
    }
  }
  return shifted;
}

/** A focus ring must stay visible on both the light and the dark page. */
function focusRing(accent: Rgb): Rgb {
  if (contrastRatio(accent, WHITE) >= MIN_RING_CONTRAST && contrastRatio(accent, INK) >= MIN_RING_CONTRAST) {
    return accent;
  }
  let best = accent;
  let bestScore = Math.min(contrastRatio(accent, WHITE), contrastRatio(accent, INK));
  for (const toward of [BLACK, WHITE]) {
    for (let step = 1; step <= 48; step += 1) {
      const candidate = mix(accent, toward, step / 48);
      const score = Math.min(contrastRatio(candidate, WHITE), contrastRatio(candidate, INK));
      if (score >= MIN_RING_CONTRAST + 0.25) {
        return candidate;
      }
      if (score > bestScore) {
        best = candidate;
        bestScore = score;
      }
    }
  }
  return best;
}

export type BrandCssVars = Record<
  | "--primary"
  | "--primary-foreground"
  | "--ring"
  | "--sidebar"
  | "--sidebar-foreground"
  | "--sidebar-primary"
  | "--sidebar-primary-foreground"
  | "--sidebar-accent"
  | "--sidebar-accent-foreground"
  | "--sidebar-border"
  | "--sidebar-ring",
  string
>;

export function brandCssVars(primary: string, accent: string): BrandCssVars | null {
  const primaryRgb = parseHexColor(primary);
  const accentRgb = parseHexColor(accent);
  if (!primaryRgb || !accentRgb) {
    return null;
  }
  const primaryPair = readablePair(primaryRgb);
  const accentPair = readablePair(accentRgb);
  // `--sidebar-primary` is both a fill (avatar) and text on `--sidebar`
  // (the brand name), so its fill must clear AA against the sidebar too.
  let sidebarPrimary = accentPair.background;
  if (contrastRatio(sidebarPrimary, primaryPair.background) < MIN_CONTRAST) {
    const shifted = ensureOnBackground(sidebarPrimary, primaryPair.background, MIN_CONTRAST);
    sidebarPrimary = readablePair(shifted).background;
    if (contrastRatio(sidebarPrimary, primaryPair.background) < MIN_CONTRAST) {
      sidebarPrimary = ensureOnBackground(sidebarPrimary, primaryPair.background, MIN_CONTRAST);
    }
  }
  const sidebarPrimaryPair = readablePair(sidebarPrimary);
  const sidebarAccentPair = readablePair(mix(primaryPair.background, primaryPair.foreground, 0.16));
  return {
    "--primary": toHex(primaryPair.background),
    "--primary-foreground": toHex(primaryPair.foreground),
    "--ring": toHex(focusRing(accentRgb)),
    "--sidebar": toHex(primaryPair.background),
    "--sidebar-foreground": toHex(primaryPair.foreground),
    "--sidebar-primary": toHex(sidebarPrimaryPair.background),
    "--sidebar-primary-foreground": toHex(sidebarPrimaryPair.foreground),
    "--sidebar-accent": toHex(sidebarAccentPair.background),
    "--sidebar-accent-foreground": toHex(sidebarAccentPair.foreground),
    "--sidebar-border": toHex(mix(primaryPair.background, primaryPair.foreground, 0.28)),
    "--sidebar-ring": toHex(ensureOnBackground(focusRing(accentRgb), primaryPair.background, MIN_RING_CONTRAST)),
  };
}
type Hsl = { h: number; s: number; l: number };

function rgbToHsl(rgb: Rgb): Hsl {
  const r = rgb.r / 255;
  const g = rgb.g / 255;
  const b = rgb.b / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  if (max === min) {
    return { h: 0, s: 0, l: l * 100 };
  }
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h = 0;
  if (max === r) {
    h = ((g - b) / d + (g < b ? 6 : 0)) * 60;
  } else if (max === g) {
    h = ((b - r) / d + 2) * 60;
  } else {
    h = ((r - g) / d + 4) * 60;
  }
  return { h, s: s * 100, l: l * 100 };
}

function hslToRgb({ h, s, l }: Hsl): Rgb {
  const hue = ((h % 360) + 360) % 360;
  const sat = Math.max(0, Math.min(100, s)) / 100;
  const light = Math.max(0, Math.min(100, l)) / 100;
  const c = (1 - Math.abs(2 * light - 1)) * sat;
  const x = c * (1 - Math.abs(((hue / 60) % 2) - 1));
  const m = light - c / 2;
  let r = 0;
  let g = 0;
  let b = 0;
  if (hue < 60) {
    r = c; g = x;
  } else if (hue < 120) {
    r = x; g = c;
  } else if (hue < 180) {
    g = c; b = x;
  } else if (hue < 240) {
    g = x; b = c;
  } else if (hue < 300) {
    r = x; b = c;
  } else {
    r = c; b = x;
  }
  return {
    r: Math.round((r + m) * 255),
    g: Math.round((g + m) * 255),
    b: Math.round((b + m) * 255),
  };
}

const ACCENT_MIN_CONTRAST_ON_PRIMARY = 2.75;

/**
 * Accent colors that work with a primary: complementary, split-complementary,
 * triadic, and analogous hues. Every suggestion stays visibly distinct from
 * the (contrast-adjusted) primary fill it will sit on in the sidebar.
 */
export function accentSuggestions(primary: string): string[] | null {
  const primaryRgb = parseHexColor(primary);
  if (!primaryRgb) {
    return null;
  }
  const primaryFill = readablePair(primaryRgb).background;
  const { h, s } = rgbToHsl(primaryRgb);
  const sat = Math.max(48, Math.min(82, s || 55));
  const plans: Array<{ offset: number; s: number; l: number }> = [
    { offset: 180, s: sat, l: 38 },
    { offset: 150, s: sat, l: 34 },
    { offset: 210, s: sat, l: 42 },
    { offset: 120, s: sat - 6, l: 36 },
    { offset: 240, s: sat - 6, l: 40 },
    { offset: 30, s: sat + 6, l: 44 },
    { offset: -30, s: sat + 6, l: 32 },
    { offset: 180, s: Math.max(40, sat - 18), l: 52 },
  ];
  const out: string[] = [];
  const fallbacks: Array<{ hex: string; contrast: number }> = [];
  for (const plan of plans) {
    let best: { hex: string; contrast: number } | null = null;
    for (const lightness of [plan.l, plan.l - 8, plan.l + 8, plan.l - 16, plan.l + 16, 28, 58, 22, 64]) {
      const candidate = hslToRgb({ h: h + plan.offset, s: plan.s, l: lightness });
      const fill = readablePair(candidate).background;
      const hex = toHex(fill);
      const contrast = contrastRatio(fill, primaryFill);
      if (!best || contrast > best.contrast) {
        best = { hex, contrast };
      }
      if (contrast >= ACCENT_MIN_CONTRAST_ON_PRIMARY && !out.includes(hex)) {
        out.push(hex);
        best = null;
        break;
      }
    }
    if (best && !out.includes(best.hex)) {
      fallbacks.push(best);
    }
  }
  fallbacks.sort((a, b) => b.contrast - a.contrast);
  for (const fallback of fallbacks) {
    if (out.length >= plans.length) {
      break;
    }
    if (!out.includes(fallback.hex)) {
      out.push(fallback.hex);
    }
  }
  return out.length > 0 ? out : null;
}
