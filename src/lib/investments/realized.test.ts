import { describe, expect, it } from "vitest";

import { realizedGains, type ShareEntry } from "./realized";

const row = (
  date: string,
  units: number,
  cashCad: number | null,
  more: Partial<ShareEntry> = {}
): ShareEntry => ({
  accountId: "tfsa",
  date,
  activityType: "Trade",
  activitySubType: units > 0 ? "BUY" : "SELL",
  units,
  cashCad,
  ...more,
});
const transfer = (date: string, units: number, accountId: string) =>
  row(date, units, null, {
    accountId,
    activityType: "InternalSecurityTransfer",
    activitySubType: null,
  });
const held = (units: Record<string, number>) => new Map(Object.entries(units));

describe("gains and losses from sold shares", () => {
  it("compares what came in with the average cost at the time", () => {
    const history = [
      row("2025-01-10", 10, 1000),
      row("2025-02-10", 10, 2000),
      row("2025-03-10", -5, -1000),
      // A later purchase doesn't change what the sold shares cost.
      row("2025-04-10", 5, 5000),
    ];
    const result = realizedGains(history, held({ tfsa: 20 }));
    expect(result).toEqual({ sales: 1, gainCad: 250, costCad: 750 });
    expect(realizedGains([...history].reverse(), held({ tfsa: 20 }))).toEqual(result);
  });

  it("counts losses, and starts again after everything is sold", () => {
    const history = [
      row("2025-01-10", 10, 1000),
      row("2025-02-10", -10, -600),
      row("2025-03-10", 10, 500),
      row("2025-04-10", -4, -400),
    ];
    expect(realizedGains(history, held({ tfsa: 6 }))).toEqual({
      sales: 2,
      gainCad: -400 + 200,
      costCad: 1200,
    });
  });

  it("says nothing was made when nothing was sold", () => {
    expect(realizedGains([], held({ tfsa: 3 }))).toEqual({ sales: 0, gainCad: 0, costCad: 0 });
    expect(realizedGains([row("2025-01-10", 1, 10)], held({ tfsa: 9 })).gainCad).toBe(0);
  });

  it("keeps each account's own cost", () => {
    const history = [
      row("2025-01-10", 10, 1000),
      row("2025-01-10", 10, 3000, { accountId: "rrsp" }),
      row("2025-02-10", -10, -2000, { accountId: "rrsp" }),
    ];
    expect(realizedGains(history, held({ tfsa: 10 })).gainCad).toBe(-1000);
  });

  it("spreads the same cost over more shares after a split or a stock dividend", () => {
    const split = { activityType: "LegacyCorporateAction", activitySubType: "SPLIT" };
    const dividend = { activityType: "StockDividend", activitySubType: null };
    const history = [
      row("2025-01-10", 10, 1000),
      row("2025-02-10", 10, null, split),
      row("2025-02-11", 5, null, dividend),
      row("2025-03-10", -5, -500),
    ];
    expect(realizedGains(history, held({ tfsa: 20 })).gainCad).toBe(300);
    // Fewer shares after a reverse split isn't a sale.
    const reverse = [
      row("2025-01-10", 10, 1000),
      row("2025-02-10", -5, null, split),
      row("2025-03-10", -5, -1500),
    ];
    expect(realizedGains(reverse, held({}))).toEqual({ sales: 1, gainCad: 500, costCad: 1000 });
  });

  it("carries the cost along when shares move between accounts", () => {
    const sold = row("2025-03-10", -10, -1500, { accountId: "rrsp" });
    const bought = row("2025-01-10", 10, 1000);
    const later = [transfer("2025-02-01", -10, "tfsa"), transfer("2025-02-05", 10, "rrsp")];
    const earlier = [transfer("2025-02-05", -10, "tfsa"), transfer("2025-02-01", 10, "rrsp")];
    const sameDay = [transfer("2025-02-05", 10, "rrsp"), transfer("2025-02-05", -10, "tfsa")];
    for (const move of [later, earlier, sameDay]) {
      expect(realizedGains([bought, ...move, sold], held({})).gainCad).toBe(500);
    }
  });

  it("doesn't guess when the history can't say what the shares cost", () => {
    const unknown = { sales: 1, gainCad: null, costCad: null };
    const sale = row("2025-03-10", -5, -500);
    // The history starts after they were bought.
    expect(realizedGains([sale], held({}))).toEqual(unknown);
    // Older shares are missing: 105 are held, and the history only knows of 5.
    expect(realizedGains([row("2025-01-10", 10, 900), sale], held({ tfsa: 105 }))).toEqual(unknown);
    // They came from somewhere the app can't see.
    expect(realizedGains([transfer("2025-01-10", 5, "tfsa"), sale], held({}))).toEqual(unknown);
    // The amount itself is missing.
    expect(realizedGains([row("2025-01-10", 5, null), sale], held({}))).toEqual(unknown);
  });

  it("can count again once shares of unknown cost are gone", () => {
    const history = [
      transfer("2025-01-10", 5, "tfsa"),
      transfer("2025-01-20", -5, "tfsa"),
      row("2025-02-10", 10, 1000),
      row("2025-03-10", -10, -1100),
    ];
    expect(realizedGains(history, held({})).gainCad).toBe(100);
  });

  it("ignores rounding in fractional shares", () => {
    const history = [row("2025-01-10", 1.2345, 100), row("2025-02-10", -1.23450001, -150)];
    expect(realizedGains(history, held({ tfsa: 0 })).gainCad).toBe(50);
  });
});
