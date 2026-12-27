import { describe, expect, it } from "vitest";

import { allocateSavings, type SavingsMove, type TrackedGoal } from "./allocate";

const day = (date: string) => new Date(`${date}T00:00:00.000Z`);
const goal = (id: string, target: number, more: Partial<TrackedGoal> = {}): TrackedGoal => ({
  id,
  target,
  pattern: "Wealthsimple",
  startDate: null,
  targetDate: null,
  createdAt: day("2026-01-01"),
  ...more,
});
const move = (date: string, amount: number, more: Partial<SavingsMove> = {}): SavingsMove => ({
  text: "TRANSFER WEALTHSIMPLE",
  accountId: "chequing",
  amount,
  date: day(date),
  ...more,
});
const saved = (goals: TrackedGoal[], moves: SavingsMove[]) =>
  Object.fromEntries(allocateSavings(goals, moves));

describe("sharing out savings between goals", () => {
  it("counts each transfer for one goal, the one due soonest first", () => {
    const goals = [
      goal("someday", 1000),
      goal("trip", 500, { targetDate: day("2027-01-01") }),
      goal("car", 800, { targetDate: day("2028-01-01") }),
    ];
    expect(saved(goals, [move("2026-02-01", 300)])).toEqual({ someday: 0, trip: 300, car: 0 });
    expect(saved(goals, [move("2026-02-01", 300), move("2026-03-01", 400)])).toEqual({
      someday: 0,
      trip: 500,
      car: 200,
    });
  });

  it("takes money that came back off again, in the opposite order", () => {
    const goals = [
      goal("trip", 500, { targetDate: day("2027-01-01") }),
      goal("car", 800, { targetDate: day("2028-01-01") }),
    ];
    const moves = [move("2026-02-01", 700), move("2026-03-01", -300)];
    expect(saved(goals, moves)).toEqual({ trip: 400, car: 0 });
    // The next transfer fills the first one up again.
    expect(saved(goals, [...moves, move("2026-04-01", 150)])).toEqual({ trip: 500, car: 50 });
  });

  it("never goes below nothing, and doesn't owe the difference later", () => {
    const moves = [move("2026-02-01", 100), move("2026-03-01", -900), move("2026-04-01", 50)];
    expect(saved([goal("trip", 500)], moves)).toEqual({ trip: 50 });
  });

  it("lets a goal pass its target, but only once all of them are full", () => {
    expect(saved([goal("trip", 500)], [move("2026-02-01", 620.55)])).toEqual({ trip: 620.55 });
    expect(
      saved(
        [goal("a", 100), goal("b", 100, { createdAt: day("2026-01-02") })],
        [move("2026-02-01", 250)]
      )
    ).toEqual({ a: 100, b: 150 });
  });

  it("looks only at the goal's own place and dates", () => {
    const goals = [
      goal("late", 500, { startDate: day("2026-03-01"), targetDate: day("2026-12-01") }),
      goal("other", 500, { pattern: "EQ BANK" }),
    ];
    const moves = [
      move("2026-02-28", 100),
      move("2026-03-01", 40),
      move("2026-03-02", 25, { text: "Eq Bank transfer" }),
      move("2026-02-01", -500),
    ];
    expect(saved(goals, moves)).toEqual({ late: 40, other: 25 });
  });

  it("doesn't take the arrival of a transfer for money coming back", () => {
    const arrival = move("2026-02-03", -200, { accountId: "savings" });
    const sent = move("2026-02-01", 200);
    expect(saved([goal("trip", 500)], [sent, arrival])).toEqual({ trip: 200 });
    // Money that returns to the account it left is money coming back.
    expect(saved([goal("trip", 500)], [sent, move("2026-02-03", -200)])).toEqual({ trip: 0 });
    // One transfer explains one arrival.
    expect(saved([goal("trip", 500)], [sent, arrival, { ...arrival }])).toEqual({ trip: 0 });
  });

  it("puts what was sent before what came back on the same day", () => {
    const moves = [move("2026-02-01", -50), move("2026-02-01", 200)];
    expect(saved([goal("trip", 500)], moves)).toEqual({ trip: 150 });
  });
});
