import { clsx, type ClassValue } from "clsx";

/**
 * Joins conditional class names (shadcn's helper, without tailwind-merge). Folio never hands these
 * components two conflicting Tailwind classes, so conflict resolution isn't needed, and leaving
 * tailwind-merge out takes ~20 KB (gzipped) off the first download.
 */
export function cn(...inputs: ClassValue[]) {
  return clsx(inputs);
}
