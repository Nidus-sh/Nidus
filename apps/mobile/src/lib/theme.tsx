import { createContext, type ReactNode, useContext, useEffect, useMemo, useState } from "react";
import { Platform, useColorScheme } from "react-native";
import { useSession } from "./session";
import { setTripBrandTint } from "./trip-activity";

export type Rgb = { r: number; g: number; b: number };

const WHITE: Rgb = { r: 255, g: 255, b: 255 };
const INK: Rgb = { r: 24, g: 24, b: 27 };
/** The darkest light-mode and lightest dark-mode surface brand text sits on. */
const LIGHT_SURFACE: Rgb = { r: 0xec, g: 0xec, b: 0xef };
const DARK_SURFACE: Rgb = { r: 0x26, g: 0x26, b: 0x2c };

export function parseHex(input: string | null | undefined): Rgb | null {
  if (!input) return null;
  const match = /^#?([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.exec(input.trim());
  if (!match) return null;
  const hex = match[1].length === 3 ? [...match[1]].map((c) => c + c).join("") : match[1];
  return {
    r: Number.parseInt(hex.slice(0, 2), 16),
    g: Number.parseInt(hex.slice(2, 4), 16),
    b: Number.parseInt(hex.slice(4, 6), 16),
  };
}

export function toHex(rgb: Rgb) {
  const channel = (v: number) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, "0");
  return `#${channel(rgb.r)}${channel(rgb.g)}${channel(rgb.b)}`;
}

/** Applies alpha (0–1) to a hex or rgb/rgba color string safely for both iOS and Android. */
export function withAlpha(color: string, alpha: number): string {
  const clamped = Math.max(0, Math.min(1, alpha));
  const hex = parseHex(color);
  if (hex) return `rgba(${hex.r},${hex.g},${hex.b},${clamped})`;
  const rgba = /^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/i.exec(color.trim());
  if (rgba) return `rgba(${rgba[1]},${rgba[2]},${rgba[3]},${clamped})`;
  return `rgba(118,118,128,${clamped})`;
}

function luminance(rgb: Rgb) {
  const linear = (c: number) => {
    const v = c / 255;
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * linear(rgb.r) + 0.7152 * linear(rgb.g) + 0.0722 * linear(rgb.b);
}

export function contrast(a: Rgb, b: Rgb) {
  const [high, low] = luminance(a) > luminance(b) ? [luminance(a), luminance(b)] : [luminance(b), luminance(a)];
  return (high + 0.05) / (low + 0.05);
}

function mix(from: Rgb, toward: Rgb, amount: number): Rgb {
  return {
    r: from.r + (toward.r - from.r) * amount,
    g: from.g + (toward.g - from.g) * amount,
    b: from.b + (toward.b - from.b) * amount,
  };
}

/** Shifted toward white or ink just far enough to read on `surface`. */
export function readable(color: Rgb, surface: Rgb, minimum = 4.5): Rgb {
  if (contrast(color, surface) >= minimum) return color;
  const toward = luminance(surface) < 0.5 ? WHITE : INK;
  for (let step = 1; step <= 48; step += 1) {
    const candidate = mix(color, toward, step / 48);
    if (contrast(candidate, surface) >= minimum) return candidate;
  }
  return toward;
}

/** Text or icons on top of this color. */
export function foregroundOn(color: Rgb) {
  return contrast(color, WHITE) >= contrast(color, INK) ? WHITE : INK;
}

export const NIDUS_PRIMARY = "#143531";
export const NIDUS_ACCENT = "#1f8a7b";
export const PRIMARY_PRESETS = ["#18181b", "#143531", "#1d3557", "#334155", "#1e4d2b", "#5b2333", "#4a3220", "#0f4c4c"];
export const ACCENT_PRESETS = ["#f59e0b", "#1f8a7b", "#2a9d8f", "#0e7490", "#1d6fb8", "#4d7c0f", "#c2410c", "#be3455"];

export type Palette = {
  dark: boolean;
  /** The app tint: the brand primary, kept readable on this mode's surfaces. */
  tint: string;
  /** Text on a filled tint button. */
  onTint: string;
  /** KPI icons, unread dots, selection rings. */
  highlight: string;
  primary: string;
  onPrimary: string;
  background: string;
  groupedBackground: string;
  sheetBackground: string;
  card: string;
  elevated: string;
  text: string;
  secondaryText: string;
  tertiaryText: string;
  separator: string;
  fill: string;
  danger: string;
  success: string;
  warning: string;
  info: string;
};

function palette(dark: boolean, primaryHex: string, accentHex: string): Palette {
  const primary = parseHex(primaryHex) ?? parseHex(NIDUS_PRIMARY)!;
  const accent = parseHex(accentHex) ?? parseHex(NIDUS_ACCENT)!;
  const surface = dark ? DARK_SURFACE : LIGHT_SURFACE;
  const tint = readable(primary, surface);
  const ios = Platform.OS === "ios";
  return {
    dark,
    tint: toHex(tint),
    onTint: toHex(foregroundOn(tint)),
    highlight: toHex(readable(accent, surface, 3)),
    primary: toHex(primary),
    onPrimary: toHex(foregroundOn(primary)),
    background: dark ? "#000000" : "#ffffff",
    groupedBackground: dark ? "#000000" : ios ? "#f2f2f7" : "#f4f4f5",
    /** A sheet's grouped background: iOS lifts sheet contents a shade in dark mode. */
    sheetBackground: dark ? (ios ? "#1c1c1e" : "#18181b") : ios ? "#f2f2f7" : "#f4f4f5",
    card: dark ? "#1c1c1e" : "#ffffff",
    elevated: dark ? "#2c2c2e" : "#ffffff",
    text: dark ? "#ffffff" : "#18181b",
    secondaryText: dark ? "rgba(235,235,245,0.6)" : "rgba(60,60,67,0.6)",
    tertiaryText: dark ? "rgba(235,235,245,0.3)" : "rgba(60,60,67,0.3)",
    separator: dark ? "rgba(84,84,88,0.65)" : "rgba(60,60,67,0.29)",
    fill: dark ? "rgba(118,118,128,0.24)" : "rgba(118,118,128,0.12)",
    danger: dark ? "#ff453a" : "#d70015",
    success: dark ? "#30d158" : "#248a3d",
    warning: dark ? "#ff9f0a" : "#c93400",
    info: dark ? "#0a84ff" : "#0040dd",
  };
}

type ThemeValue = Palette & {
  /** Unsaved colors from the My colors editor, painted live until saved or discarded. */
  setPreview: (preview: { primary: string; accent: string } | null) => void;
};

const ThemeContext = createContext<ThemeValue | null>(null);

/** The person's own colors, else the company's, else Nidus's; light or dark from the system. */
export function ThemeProvider({ children, forceDark }: { children: ReactNode; forceDark?: boolean }) {
  const scheme = useColorScheme();
  const { access } = useSession();
  const [preview, setPreview] = useState<{ primary: string; accent: string } | null>(null);
  const primary =
    preview?.primary ?? access?.appearance?.primaryColor ?? access?.company?.primaryColor ?? NIDUS_PRIMARY;
  const accent = preview?.accent ?? access?.appearance?.accentColor ?? access?.company?.accentColor ?? NIDUS_ACCENT;
  const dark = forceDark ?? scheme === "dark";
  const value = useMemo(() => ({ ...palette(dark, primary, accent), setPreview }), [dark, primary, accent]);
  // The trip Live Activity draws outside the app, so hand it the brand tint for both appearances.
  useEffect(() => {
    setTripBrandTint(palette(false, primary, accent).tint, palette(true, primary, accent).tint);
  }, [primary, accent]);
  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useTheme() {
  const value = useContext(ThemeContext);
  if (!value) throw new Error("useTheme outside ThemeProvider");
  return value;
}

/** Asset status colors, matching the web badges. */
export function statusColor(theme: Palette, status: string) {
  switch (status) {
    case "in_stock":
      return theme.success;
    case "assigned":
      return theme.info;
    case "in_repair":
      return theme.warning;
    case "lost":
      return theme.danger;
    case "pending":
      return theme.dark ? "#bf5af2" : "#8944ab";
    default:
      return theme.secondaryText;
  }
}
