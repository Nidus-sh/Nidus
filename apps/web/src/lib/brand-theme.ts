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
  const sidebarAccent = mix(primaryPair.background, primaryPair.foreground, 0.16);
  const sidebarAccentForeground =
    contrastRatio(sidebarAccent, primaryPair.foreground) >= MIN_CONTRAST
      ? primaryPair.foreground
      : contrastingForeground(sidebarAccent);
  return {
    "--primary": toHex(primaryPair.background),
    "--primary-foreground": toHex(primaryPair.foreground),
    "--ring": toHex(accentRgb),
    "--sidebar": toHex(primaryPair.background),
    "--sidebar-foreground": toHex(primaryPair.foreground),
    "--sidebar-primary": toHex(accentPair.background),
    "--sidebar-primary-foreground": toHex(accentPair.foreground),
    "--sidebar-accent": toHex(sidebarAccent),
    "--sidebar-accent-foreground": toHex(sidebarAccentForeground),
    "--sidebar-border": toHex(mix(primaryPair.background, primaryPair.foreground, 0.28)),
    "--sidebar-ring": toHex(accentRgb),
  };
}
