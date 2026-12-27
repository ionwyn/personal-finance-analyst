import { describe, expect, it } from "vitest";

import {
  bankCategoryOptions,
  checkCategoryName,
  formatCategoryName,
  formatDetailedCategory,
} from "./category";
import {
  bankCategoryOf,
  chooseCategory,
  choiceDirection,
  findRule,
  isRefund,
  txnTypeForChoice,
} from "./choices";
import { categorizeForSpending } from "./classify";
import { categoryColor } from "./color";

const food = { primary: "FOOD_AND_DRINK", detailed: "FOOD_AND_DRINK_GROCERIES" };
const transferIn = { primary: "TRANSFER_IN", detailed: "TRANSFER_IN_DEPOSIT" };
const rule = (direction: "in" | "out", category = "Kids") => ({
  id: direction,
  merchant: "METRO",
  direction,
  category,
});

describe("category names", () => {
  it("shows the bank's codes as words, and someone's own name as they wrote it", () => {
    expect(formatCategoryName("FOOD_AND_DRINK")).toBe("Food and drink");
    expect(formatCategoryName("SOME_NEW_CODE")).toBe("Some new code");
    expect(formatCategoryName("RRSP")).toBe("RRSP");
    expect(formatCategoryName("Kids' sports")).toBe("Kids' sports");
    expect(formatCategoryName(null)).toBe("Uncategorized");
  });

  it("gives the most used categories a colour each", () => {
    const common = [
      "FOOD_AND_DRINK",
      "RENT_AND_UTILITIES",
      "GENERAL_MERCHANDISE",
      "TRANSPORTATION",
    ];
    const colors = [...common, "ENTERTAINMENT", "TRAVEL", "GENERAL_SERVICES", "MEDICAL"];
    expect(new Set(colors.map(categoryColor)).size).toBe(8);
    expect(categoryColor("Kids")).toMatch(/^var\(--cat-\d\)$/);
  });

  it("doesn't repeat the category in its details", () => {
    expect(formatDetailedCategory("FOOD_AND_DRINK", "FOOD_AND_DRINK_GROCERIES")).toBe("Groceries");
    expect(formatDetailedCategory("ENTERTAINMENT", "ENTERTAINMENT")).toBe("Entertainment");
  });

  it("refuses names that would be mistaken for the bank's", () => {
    expect(checkCategoryName("  Kids   sports ")).toEqual({ name: "Kids sports" });
    for (const name of [
      "",
      " ",
      "travel",
      "FOOD_AND_DRINK",
      "food and drink",
      "uncategorized",
      "a_b",
      "x".repeat(41),
    ]) {
      expect(checkCategoryName(name), name).toHaveProperty("problem");
    }
  });
});

describe("choosing a category", () => {
  it("goes by what was picked for the transaction, then its merchant, then the bank", () => {
    expect(chooseCategory(food, null, undefined)).toMatchObject({
      categoryPrimary: "FOOD_AND_DRINK",
      categoryDetailed: "FOOD_AND_DRINK_GROCERIES",
      categorySource: "bank",
      bankCategoryPrimary: null,
    });
    expect(chooseCategory(food, null, rule("out"))).toMatchObject({
      categoryPrimary: "Kids",
      categoryDetailed: null,
      categorySource: "rule",
    });
    expect(chooseCategory(food, { category: "Pets" }, rule("out"))).toMatchObject({
      categoryPrimary: "Pets",
      categorySource: "user",
    });
  });

  it("always knows what the bank said", () => {
    for (const own of [null, { category: "Pets" }, { category: "FOOD_AND_DRINK" }]) {
      expect(bankCategoryOf(chooseCategory(food, own, rule("out")))).toEqual(food);
    }
  });

  it("keeps the bank's detail only with the bank's own category", () => {
    const back = chooseCategory(food, { category: "FOOD_AND_DRINK" }, rule("out"));
    expect(back.categoryDetailed).toBe("FOOD_AND_DRINK_GROCERIES");
  });
});

describe("choices for a whole merchant", () => {
  const at = (amount: number, bank = food) => ({ merchant: "METRO", amount, bank });

  it("tell money out from money in, and take refunds along with purchases", () => {
    expect(findRule([rule("out")], at(20))?.id).toBe("out");
    expect(findRule([rule("out")], at(-20))?.id).toBe("out");
    expect(findRule([rule("out")], at(-20, transferIn))).toBeUndefined();
    expect(findRule([rule("in")], at(20))).toBeUndefined();
    expect(findRule([rule("out"), rule("in")], at(-20))?.id).toBe("in");
    expect(findRule([rule("out")], { ...at(20), merchant: "METROPOLIS" })).toBeUndefined();
    expect(
      findRule([{ ...rule("out"), merchant: "" }], { ...at(20), merchant: "" })
    ).toBeUndefined();
  });

  it("are about purchases when picked on a refund, unless it was income", () => {
    expect(isRefund(-20, food)).toBe(true);
    expect(isRefund(-20, { primary: null, detailed: null })).toBe(false);
    expect(choiceDirection(true, true, "Kids")).toBe("out");
    expect(choiceDirection(true, true, "INCOME")).toBe("in");
    expect(choiceDirection(true, false, "Kids")).toBe("in");
    expect(choiceDirection(false, false, "TRANSFER_OUT")).toBe("out");
  });
});

it("a picked category decides what counts as spending, for every option in the list", () => {
  const bucket = (category: string, moneyIn: boolean) =>
    categorizeForSpending({
      ...chooseCategory(transferIn, { category }, undefined),
      amount: moneyIn ? -5 : 5,
      txnType: txnTypeForChoice(category),
      removed: false,
      supersededById: null,
    });
  for (const moneyIn of [true, false]) {
    const { spending } = bankCategoryOptions(moneyIn);
    for (const { value } of [...spending, { value: "Kids" }]) {
      expect(bucket(value, moneyIn), value).toBe("spending");
    }
  }
  expect(bankCategoryOptions(true).notSpending.map((o) => bucket(o.value, true))).toEqual([
    "income",
    "transfer",
  ]);
  expect(bankCategoryOptions(false).notSpending.map((o) => bucket(o.value, false))).toEqual([
    "settlement",
    "transfer",
  ]);
});
