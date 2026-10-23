import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export function convexIsPlaceholder() {
  return import.meta.env.VITE_CONVEX_URL.includes("placeholder.convex");
}
