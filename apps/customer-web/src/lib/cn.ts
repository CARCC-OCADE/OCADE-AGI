import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

/** Joins class names and lets the later Tailwind utility win. Reconstructed from `cn` in `_ssr/router-CbuqDVNT.mjs`. */
export function cn(...inputs: ClassValue[]): string {
  return twMerge(clsx(inputs));
}
