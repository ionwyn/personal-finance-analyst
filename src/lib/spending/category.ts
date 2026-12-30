export const UNCATEGORIZED = "Uncategorized";

/** The bank's categories (Plaid's), and what the app calls them. */
const SPENDING_CATEGORIES: Record<string, string> = {
  BANK_FEES: "Bank fees",
  ENTERTAINMENT: "Entertainment",
  FOOD_AND_DRINK: "Food and drink",
  GENERAL_MERCHANDISE: "General merchandise",
  GENERAL_SERVICES: "General services",
  GOVERNMENT_AND_NON_PROFIT: "Government and non-profit",
  HOME_IMPROVEMENT: "Home improvement",
  MEDICAL: "Medical",
  PERSONAL_CARE: "Personal care",
  RENT_AND_UTILITIES: "Rent and utilities",
  TRANSPORTATION: "Transportation",
  TRAVEL: "Travel",
};
const OTHER_CATEGORIES: Record<string, string> = {
  INCOME: "Income",
  LOAN_PAYMENTS: "Loan payments",
  TRANSFER_IN: "Transfer in",
  TRANSFER_OUT: "Transfer out",
};
const BANK_CATEGORIES: Record<string, string> = { ...SPENDING_CATEGORIES, ...OTHER_CATEGORIES };

/** The bank's categories whose name has these words in it. */
export const bankCategoriesNamed = (words: string) =>
  Object.keys(BANK_CATEGORIES).filter((code) =>
    BANK_CATEGORIES[code].toLowerCase().includes(words.trim().toLowerCase())
  );

export const isBankCategory = (value: string) => Object.hasOwn(BANK_CATEGORIES, value);

const inWords = (code: string) => {
  const words = code.toLowerCase().replaceAll("_", " ");
  return words[0].toUpperCase() + words.slice(1);
};

/**
 * What to call a category. The bank's are codes like `FOOD_AND_DRINK`. Someone's own
 * category is stored as its name, so it's shown exactly as they wrote it.
 */
export function formatCategoryName(raw: string | null | undefined): string {
  if (!raw) return UNCATEGORIZED;
  if (isBankCategory(raw)) return BANK_CATEGORIES[raw];
  return raw.includes("_") ? inWords(raw) : raw;
}

/** `FOOD_AND_DRINK_GROCERIES` inside `FOOD_AND_DRINK` is just `Groceries`. */
export function formatDetailedCategory(primary: string | null, detailed: string): string {
  const prefix = `${primary}_`;
  return inWords(detailed.startsWith(prefix) ? detailed.slice(prefix.length) : detailed);
}

type CategoryOption = { value: string; label: string };
const options = (codes: Record<string, string>): CategoryOption[] =>
  Object.entries(codes).map(([value, label]) => ({ value, label }));

/** What can be picked from the bank's list, for money going one way or the other. */
export function bankCategoryOptions(moneyIn: boolean) {
  const other = moneyIn ? ["INCOME", "TRANSFER_IN"] : ["LOAN_PAYMENTS", "TRANSFER_OUT"];
  return {
    spending: options(SPENDING_CATEGORIES),
    notSpending: other.map((value) => ({ value, label: OTHER_CATEGORIES[value] })),
  };
}

export const isSpendingCategory = (value: string) => !Object.hasOwn(OTHER_CATEGORIES, value);

export const MAX_CATEGORY_NAME = 40;

/** A name for someone's own category, tidied up, or what's wrong with it. */
export function checkCategoryName(input: string): { name: string } | { problem: string } {
  const name = input.replace(/\s+/g, " ").trim();
  if (!name) return { problem: "Give it a name." };
  if (name.length > MAX_CATEGORY_NAME) {
    return { problem: `Use at most ${MAX_CATEGORY_NAME} characters.` };
  }
  // Underscores are how the bank's codes are recognised.
  if (/[_\p{Cc}]/u.test(name)) return { problem: "Use letters, numbers and spaces." };
  const taken = [UNCATEGORIZED, ...Object.keys(BANK_CATEGORIES), ...Object.values(BANK_CATEGORIES)];
  if (taken.some((existing) => existing.toLowerCase() === name.toLowerCase())) {
    return { problem: `“${name}” is already in the list.` };
  }
  return { name };
}
