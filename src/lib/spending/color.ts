import { formatCategoryName } from "./category";

export const FALLBACK_COLORS = [
  "var(--cat-1)",
  "var(--cat-2)",
  "var(--cat-3)",
  "var(--cat-4)",
  "var(--cat-5)",
  "var(--cat-6)",
  "var(--cat-7)",
  "var(--cat-8)",
];

export function hashColor(str: string): string {
  let h = 0;
  for (let i = 0; i < str.length; i++) h = str.charCodeAt(i) + ((h << 5) - h);
  return FALLBACK_COLORS[Math.abs(h) % FALLBACK_COLORS.length];
}

/**
 * There are eight colours, so the eight categories people spend most in each have their own.
 * The rest share, and so do categories people made themselves.
 */
const BANK_COLORS = [
  "FOOD_AND_DRINK",
  "RENT_AND_UTILITIES",
  "GENERAL_MERCHANDISE",
  "TRANSPORTATION",
  "ENTERTAINMENT",
  "TRAVEL",
  "GENERAL_SERVICES",
  "MEDICAL",
  "PERSONAL_CARE",
  "HOME_IMPROVEMENT",
  "BANK_FEES",
  "GOVERNMENT_AND_NON_PROFIT",
];

/** The colour of a category, the same on every page. */
export function categoryColor(raw: string | null): string {
  if (raw === "INCOME") return "var(--pos)";
  const index = raw ? BANK_COLORS.indexOf(raw) : -1;
  return index < 0
    ? hashColor(formatCategoryName(raw))
    : FALLBACK_COLORS[index % FALLBACK_COLORS.length];
}
