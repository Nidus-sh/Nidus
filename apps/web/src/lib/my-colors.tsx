import { createContext, useContext } from "react";

export type BrandColors = { primaryColor: string; accentColor: string };

/**
 * What the Profile page needs to edit "My colors": the company default, the
 * colors in effect now, and `onPreview` to repaint the app shell live while
 * editing. The app shell provides it; `null` outside a company.
 */
export type MyColorsValue = {
  company: BrandColors;
  current: BrandColors;
  hasOverride: boolean;
  brandName: string;
  name: string;
  onPreview: (colors: BrandColors | null) => void;
};

export const MyColorsContext = createContext<MyColorsValue | null>(null);

export function useMyColors() {
  return useContext(MyColorsContext);
}
