import { describe, expect, it } from "vitest";

import { findInsights, type InsightInput, type InsightTxn } from "@/lib/insights/rules";

const today = "2026-12-20";
let id = 0;
const txn = (date: string, amount: number, merchant = "Corner Shop", rest = {}): InsightTxn => ({
  id: `t${(id += 1)}`,
  date,
  amount,
  accountId: "visa",
  name: merchant,
  merchantName: merchant,
  category: "FOOD_AND_DRINK",
  pending: false,
  ...rest,
});

const input = (change: Partial<InsightInput> = {}): InsightInput => ({
  today,
  spending: [],
  forecast: null,
  billsNextWeek: [],
  unconfirmedBills: 0,
  budgets: [],
  goals: [],
  cards: [],
  connections: [],
  categoryLabel: (raw) => raw,
  ...change,
});
const kinds = (change: Partial<InsightInput>) => findInsights(input(change)).map((i) => i.kind);
const monthly = (amounts: number[], merchant = "Netflix") =>
  amounts.map((amount, i) =>
    txn(`2026-${String(13 - amounts.length + i).padStart(2, "0")}-05`, amount, merchant)
  );

describe("insight rules", () => {
  it("says nothing when there's nothing to say", () => {
    expect(findInsights(input())).toEqual([]);
  });

  it("warns about the balance, and puts alerts first", () => {
    const found = findInsights(
      input({
        unconfirmedBills: 2,
        forecast: {
          firstBelowZero: "2027-01-10",
          firstBelowAlert: "2027-01-04",
          lowest: { date: "2027-01-11", balance: -120 },
          cushion: 500,
        },
      })
    );
    expect(found.map((i) => i.kind)).toEqual(["low_balance", "confirm_bills"]);
    expect(found[0]).toMatchObject({ tone: "alert", key: "low_balance:zero:2027-01" });
  });

  it("spots a price rise on a steady monthly bill", () => {
    const [found] = findInsights(input({ spending: monthly([16.99, 16.99, 16.99, 18.99]) }));
    expect(found).toMatchObject({ kind: "price_change", title: "Netflix went up to $18.99" });
    expect(found.detail).toContain("$24 more a year");
  });

  it("doesn't call varying bills, one-offs or price cuts a rise", () => {
    expect(kinds({ spending: monthly([80, 95, 60, 110], "Hydro") })).toEqual([]);
    expect(kinds({ spending: monthly([16.99, 16.99, 16.99, 89.99]) })).toEqual([]);
    expect(kinds({ spending: monthly([16.99, 16.99, 16.99, 12.99]) })).toEqual([]);
  });

  it("flags a rare double charge but not a daily habit", () => {
    const pair = [txn("2026-12-15", 64.2, "Bistro"), txn("2026-12-15", 64.2, "Bistro")];
    expect(kinds({ spending: pair })).toEqual(["double_charge"]);
    const habit = Array.from({ length: 12 }, (_, i) =>
      txn(`2026-12-${String(i + 5).padStart(2, "0")}`, 5.5, "Transit")
    );
    expect(kinds({ spending: habit })).toEqual([]);
    // Whichever of the two the database gives first.
    const keys = [pair, [...pair].reverse()].map((spending) => findInsights(input({ spending })));
    expect(keys[0][0].key).toBe(keys[1][0].key);
    // One of them may still disappear.
    expect(kinds({ spending: [pair[0], { ...pair[1], pending: true }] })).toEqual([]);
    // Same amount on two different cards is two people, or two purchases.
    expect(kinds({ spending: [pair[0], { ...pair[1], accountId: "chequing" }] })).toEqual([]);
  });

  it("projects budgets only once the month is under way", () => {
    const budgets = [
      { id: "b", category: "FOOD_AND_DRINK", label: "Dining", cap: 300, spent: 250 },
    ];
    expect(kinds({ budgets })).toEqual(["budget_pace"]);
    expect(kinds({ budgets, today: "2026-12-05" })).toEqual([]);
    const [over] = findInsights(input({ budgets: [{ ...budgets[0], spent: 320 }] }));
    expect(over).toMatchObject({
      kind: "budget_over",
      category: budgets[0].category,
      budget: { spent: 320, cap: budgets[0].cap },
    });
    expect(kinds({ budgets: [{ ...budgets[0], spent: 180 }] })).toEqual([]);
    const [nearEnd] = findInsights(
      input({ budgets: [{ ...budgets[0], spent: 320 }], today: "2026-12-30" })
    );
    expect(nearEnd.detail).toContain("with 1 day left this month");
  });

  it("compares this month with the same days of earlier months", () => {
    const past = ["2026-09", "2026-10", "2026-11"].flatMap((m) => [
      txn(`${m}-01`, 1),
      txn(`${m}-10`, 200),
      txn(`${m}-28`, 900), // after today's day, so it must not count
    ]);
    expect(kinds({ spending: [...past, txn("2026-12-10", 420)] })).toEqual(["category_up"]);
    expect(kinds({ spending: [...past, txn("2026-12-10", 100)] })).toEqual(["spending_down"]);
    expect(kinds({ spending: [...past, txn("2026-12-10", 205)] })).toEqual([]);
  });

  it("points out a large charge somewhere new", () => {
    const history = ["2026-09-01", "2026-10-01", "2026-11-01"].map((d) => txn(d, 30));
    const found = findInsights(
      input({ spending: [...history, txn("2026-12-18", 640, "Gadget Co")] })
    );
    expect(found.find((i) => i.kind === "new_merchant")?.title).toBe(
      "First time at Gadget Co: $640.00"
    );
    // The same charge explains the category jump.
    expect(found.find((i) => i.kind === "category_up")?.detail).toBe(
      "Mostly one charge: $640 at Gadget Co."
    );
    // With two weeks of history, everywhere is new.
    expect(
      kinds({ spending: [txn("2026-12-10", 20), txn("2026-12-18", 640, "Gadget Co")] })
    ).toEqual([]);
  });

  it("covers cards, goals and connections", () => {
    const goal = {
      id: "g",
      name: "Trip",
      target: 1200,
      startDate: "2026-07-01",
      targetDate: "2027-07-01",
    };
    expect(kinds({ goals: [{ ...goal, saved: 100 }] })).toEqual(["goal_pace"]);
    expect(kinds({ goals: [{ ...goal, saved: 600 }] })).toEqual([]);
    expect(kinds({ goals: [{ ...goal, saved: 1200 }] })).toEqual(["goal_reached"]);
    expect(kinds({ cards: [{ id: "c", name: "Visa", owed: 400, limit: 1000 }] })).toEqual([
      "card_use",
    ]);
    expect(kinds({ cards: [{ id: "c", name: "Visa", owed: 400, limit: 0 }] })).toEqual([]);
    const bank = { id: "i", name: "TD", failing: false, hoursSinceSync: 100 };
    expect(kinds({ connections: [bank] })).toEqual(["sync_problem"]);
    expect(kinds({ connections: [{ ...bank, hoursSinceSync: 5 }] })).toEqual([]);
  });

  it("warns before a bank stops updating, and says when it has more accounts", () => {
    const bank = { id: "i", name: "TD", failing: false, hoursSinceSync: 5 };
    const found = (more: object, today = "2026-12-20") =>
      findInsights(input({ today, connections: [{ ...bank, ...more }] }));

    expect(found({ stopsOn: "2026-12-26" })[0]).toMatchObject({
      kind: "sync_ending",
      title: "TD will stop updating around Dec 26",
      href: "/app/accounts",
    });
    expect(found({ stopsOn: "2026-12-26" }, "2026-12-27")[0].title).toBe(
      "TD will stop updating soon"
    );
    expect(found({ newAccountsOn: "2026-12-19" }).map((i) => i.kind)).toEqual(["new_accounts"]);
    // Once it has stopped, that's the only thing worth saying.
    const both = { stopsOn: "2026-12-26", newAccountsOn: "2026-12-19" };
    expect(found(both)).toHaveLength(2);
    expect(found({ ...both, failing: true }).map((i) => i.kind)).toEqual(["sync_problem"]);
    expect(found({ ...both, disconnected: true })[0].title).toBe("TD is disconnected");
  });

  it("keeps the same key from day to day so a dismissal sticks", () => {
    const budgets = [
      { id: "b", category: "FOOD_AND_DRINK", label: "Dining", cap: 300, spent: 250 },
    ];
    const key = (day: string, spent: number) =>
      findInsights(input({ today: day, budgets: [{ ...budgets[0], spent }] }))[0].key;
    expect(key("2026-12-20", 250)).toBe(key("2026-12-22", 270));
  });
});
