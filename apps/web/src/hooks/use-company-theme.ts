import { useEffect, useMemo } from "react";
import { companyThemeVars } from "~/lib/brand-theme";

/**
 * Company theme variables (brand fills and the dark-mode accent tint) for a
 * branded surface. Returns the inline style for the wrapper (first paint) and
 * mirrors the same variables onto `html` while mounted, so the body and
 * portaled dialogs, menus, and toasts pick up the company theme too. Removed
 * on unmount, so the marketing site and operator console keep the defaults.
 */
export function useCompanyTheme(colors: { primaryColor: string; accentColor: string } | null | undefined) {
  const primary = colors?.primaryColor ?? null;
  const accent = colors?.accentColor ?? null;
  const vars = useMemo(
    () => (primary !== null && accent !== null ? companyThemeVars(primary, accent) : null),
    [primary, accent],
  );

  useEffect(() => {
    if (!vars) {
      return;
    }
    const root = document.documentElement;
    for (const [name, value] of Object.entries(vars)) {
      root.style.setProperty(name, value);
    }
    root.classList.add("brand-tint");
    return () => {
      for (const name of Object.keys(vars)) {
        root.style.removeProperty(name);
      }
      root.classList.remove("brand-tint");
    };
  }, [vars]);

  return vars;
}
