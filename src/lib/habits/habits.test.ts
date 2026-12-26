import { describe, expect, it } from "vitest";

import {
  calibration,
  chanceOfGap,
  checksPerDay,
  compareChecks,
  researchBeforeBuying,
  wasOnAllDay,
  watchlistToPurchase,
} from "@/lib/habits/habits";
import { habitFor, habitSymbol } from "@/lib/habits/paths";
import { seededRandom } from "@/lib/seeded-random";

const day = (n: number) => new Date(Date.UTC(2026, 0, n)).toISOString().slice(0, 10);
const ALWAYS = [{ from: "2025-01-01", to: null }];

/** Market days that go up and down in turns, with the checks given for each kind. */
function market(days: number, checksUp: (i: number) => number, checksDown: (i: number) => number) {
  const worth = [{ day: day(0), index: 100 }];
  const perDay = new Map<string, number>();
  for (let i = 1; i <= days; i++) {
    const isUp = i % 2 === 1;
    worth.push({ day: day(i), index: isUp ? 101 : 100 });
    perDay.set(day(i), isUp ? checksUp(i) : checksDown(i));
  }
  return { worth, perDay };
}

describe("checking the portfolio", () => {
  const at = (time: string) => new Date(`2026-03-02T${time}Z`);

  it("counts looks, not page loads", () => {
    const times = ["09:00:00", "09:04:00", "09:12:00", "15:00:00"].map(at);
    expect(checksPerDay(times, () => "2026-03-02").get("2026-03-02")).toBe(2);
  });

  it("only goes by days it was on from start to end", () => {
    const periods = [
      { from: "2026-03-02", to: "2026-03-05" },
      { from: "2026-03-09", to: null },
    ];
    expect(
      ["02", "03", "04", "05", "07", "09", "10"].map((d) => wasOnAllDay(periods, `2026-03-${d}`))
    ).toEqual([false, true, true, false, false, false, true]);
  });

  it("says nothing before there's enough to go by", () => {
    const { worth, perDay } = market(
      18,
      () => 0,
      () => 9
    );
    expect(compareChecks(perDay, worth, ALWAYS).verdict).toBe("too-early");
  });

  it("notices someone who looks more when it falls", () => {
    const { worth, perDay } = market(
      40,
      (i) => i % 3,
      (i) => 2 + (i % 3)
    );
    const habit = compareChecks(perDay, worth, ALWAYS);
    expect(habit.verdict).toBe("more-when-down");
    expect(habit.up.days).toBe(20);
    expect(habit.down.perDay).toBeGreaterThan(habit.up.perDay);
  });

  it("leaves out days it didn't move, and days it wasn't on", () => {
    const worth = [100, 101, 101, 100, 102].map((index, i) => ({ day: day(i + 1), index }));
    const habit = compareChecks(new Map(), worth, [{ from: day(3), to: null }]);
    expect([habit.up.days, habit.down.days]).toEqual([1, 1]);
  });

  it("rarely sees a habit where there is none", () => {
    const random = seededRandom(7);
    const looks = () => Math.floor(random() * 4);
    const found = Array.from({ length: 200 }, () => {
      const { worth, perDay } = market(60, looks, looks);
      return compareChecks(perDay, worth, ALWAYS).verdict;
    }).filter((verdict) => verdict !== "no-difference");
    expect(found.length).toBeLessThanOrEqual(6);
  });

  it("gives the same answer twice", () => {
    const [a, b] = [
      [0, 1, 2, 1],
      [1, 3, 2, 2],
    ];
    expect(chanceOfGap(a, b)).toBe(chanceOfGap(a, b));
    expect(chanceOfGap([1, 1], [1, 1])).toBe(1);
  });
});

describe("reading before buying", () => {
  const visit = (symbol: string, n: number, seconds: number) => ({ symbol, day: day(n), seconds });

  it("adds up the two weeks before, and the day itself", () => {
    const { purchases } = researchBeforeBuying(
      [{ symbol: "SHOP", day: day(20) }],
      [
        visit("SHOP", 5, 1000),
        visit("SHOP", 6, 60),
        visit("SHOP", 20, 30),
        visit("SHOP", 21, 1000),
        visit("TD", 19, 1000),
      ],
      ALWAYS
    );
    expect(purchases).toEqual([{ symbol: "SHOP", day: day(20), seconds: 90, isNew: true }]);
  });

  it("tells a first purchase from buying more, and one order from its parts", () => {
    const buys = [20, 10, 10].map((n) => ({ symbol: "SHOP", day: day(n) }));
    const { purchases, newPurchases } = researchBeforeBuying(buys, [], ALWAYS);
    expect(purchases.map(({ isNew }) => isNew)).toEqual([false, true]);
    expect(newPurchases).toBe(1);
  });

  it("skips purchases it wasn't on for two weeks before, but remembers them", () => {
    const buys = [10, 18].map((n) => ({ symbol: "SHOP", day: day(n) }));
    const { purchases } = researchBeforeBuying(buys, [], [{ from: day(4), to: null }]);
    expect(purchases).toEqual([{ symbol: "SHOP", day: day(18), seconds: 0, isNew: false }]);
  });

  it("waits for five new purchases", () => {
    const buys = (n: number) =>
      Array.from({ length: n }, (_, i) => ({ symbol: `S${i}`, day: day(20 + i) }));
    const research = [visit("S0", 19, 600), visit("S1", 19, 60), visit("S2", 19, 300)];
    expect(researchBeforeBuying(buys(4), research, ALWAYS).usual).toBeNull();
    expect(researchBeforeBuying(buys(5), research, ALWAYS).usual).toBe(60);
  });
});

describe("from watchlist to purchase", () => {
  const change = (symbol: string, n: number, added = true) => ({ symbol, day: day(n), added });

  it("follows each one to where it ended", () => {
    const { watched, bought, dropped } = watchlistToPurchase(
      [
        change("A", 1),
        change("B", 1),
        change("C", 2),
        change("A", 8, false),
        change("B", 9, false),
      ],
      [
        { symbol: "A", day: day(8) },
        { symbol: "C", day: day(1) },
      ],
      day(12)
    );
    expect(watched.map(({ symbol, outcome, days }) => [symbol, outcome, days])).toEqual([
      ["C", "watching", 10],
      ["B", "dropped", 8],
      ["A", "bought", 7],
    ]);
    expect([bought, dropped]).toEqual([1, 1]);
  });

  it("gives a purchase to the time it was added last", () => {
    const { watched } = watchlistToPurchase(
      [change("A", 1), change("A", 3, false), change("A", 10)],
      [{ symbol: "A", day: day(12) }],
      day(20)
    );
    expect(watched.map(({ outcome }) => outcome)).toEqual(["bought", "dropped"]);
  });
});

it("compares being sure with being right, and leaves out what can't be told", () => {
  const { judged, levels } = calibration([
    { sureness: "VERY", verdict: "RIGHT" },
    { sureness: "VERY", verdict: "WRONG" },
    { sureness: "GUESS", verdict: "UNCLEAR" },
    { sureness: "GUESS", verdict: null },
  ]);
  expect(judged).toBe(2);
  expect(levels.find(({ sureness }) => sureness === "VERY")).toMatchObject({ judged: 2, right: 1 });
});

describe("which pages say something", () => {
  it("knows the portfolio from a security's page", () => {
    expect(habitFor("/app/portfolio")).toEqual({ kind: "portfolio" });
    expect(habitFor("/app/portfolio/holdings")).toEqual({ kind: "portfolio" });
    expect(habitFor("/app/portfolio/SHOP.TO")).toEqual({ kind: "research", symbol: "SHOP" });
    expect(habitFor("/app/transactions")).toBeNull();
    expect(habitFor("/app/portfolio/%E0%A4%A")).toBeNull();
  });

  it("writes a ticker one way, however a provider does", () => {
    expect([" shop.to ", "BRK-B", "BRK.B"].map(habitSymbol)).toEqual(["SHOP", "BRK.B", "BRK.B"]);
  });
});
