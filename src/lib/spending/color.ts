const COLORS = [
  "var(--cat-1)",
  "var(--cat-2)",
  "var(--cat-3)",
  "var(--cat-4)",
  "var(--cat-5)",
  "var(--cat-6)",
  "var(--cat-7)",
];
const NEUTRAL = "var(--cat-8)";

/** A colour of its own for a thing with a name, like a savings goal. The same name keeps it. */
export function hashColor(str: string): string {
  let h = 0;
  for (let i = 0; i < str.length; i++) h = str.charCodeAt(i) + ((h << 5) - h);
  return COLORS[Math.abs(h) % COLORS.length];
}

/**
 * The seven categories people spend most in have a colour each, in the order that keeps
 * neighbours apart for colour-blind people. Everything else is grey: more colours than this
 * can't be told apart. Every category also has a picture (`components/shared/category-icon.tsx`).
 */
const WITH_COLOR = [
  "FOOD_AND_DRINK",
  "RENT_AND_UTILITIES",
  "GENERAL_MERCHANDISE",
  "TRANSPORTATION",
  "ENTERTAINMENT",
  "TRAVEL",
  "GENERAL_SERVICES",
];

/** The colour of a category, the same on every page. */
export function categoryColor(raw: string | null): string {
  if (raw === "INCOME") return "var(--pos)";
  return COLORS[raw ? WITH_COLOR.indexOf(raw) : -1] ?? NEUTRAL;
}
