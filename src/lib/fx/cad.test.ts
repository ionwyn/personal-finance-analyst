import { Prisma } from "@prisma/client";
import { beforeEach, describe, expect, it, vi } from "vitest";

const getHistoricalCadRates = vi.hoisted(() => vi.fn());
vi.mock("@/lib/market-data", () => ({ getHistoricalCadRates }));
vi.mock("@/lib/prisma", () => ({ prisma: {} }));

import { amountInCad, balancesInCad, foreignCurrency, loadCadRates, rateLookup } from "./cad";

const day = (iso: string) => new Date(`${iso}T00:00:00.000Z`);
const money = (value: number) => new Prisma.Decimal(value);
const usd = { isoCurrencyCode: "USD", unofficialCurrencyCode: null };
const FRIDAY = { date: "2026-12-18", rate: 1.4426 };
const MONDAY = { date: "2026-12-21", rate: 1.4394 };

beforeEach(() => getHistoricalCadRates.mockReset());

describe("rateLookup", () => {
  it("uses the last rate before a weekend", () => {
    const rate = rateLookup([MONDAY, FRIDAY]);
    expect(rate(day("2026-12-20"))?.toNumber()).toBe(1.4426);
    expect(rate(day("2026-12-21"))?.toNumber()).toBe(1.4394);
  });

  it("doesn't use a rate from another time altogether", () => {
    expect(rateLookup([FRIDAY])(day("2026-06-01"))).toBeNull();
    expect(rateLookup([])(day("2026-12-18"))).toBeNull();
  });
});

describe("amountInCad", () => {
  const rates = rateLookup([FRIDAY]);
  const row = { amount: money(12.5), date: day("2026-12-19") };

  it("leaves Canadian dollars alone, and takes no currency to mean them", () => {
    const cad = { isoCurrencyCode: "CAD", unofficialCurrencyCode: null };
    const none = { isoCurrencyCode: null, unofficialCurrencyCode: null };
    for (const codes of [cad, none]) {
      expect(foreignCurrency(codes)).toBeNull();
      expect(amountInCad({ ...row, ...codes }, () => null)).toEqual({
        amount: row.amount,
        originalAmount: null,
        fxRate: null,
      });
    }
  });

  it("converts to the cent and keeps the original, refunds included", () => {
    const converted = amountInCad({ ...row, ...usd }, (_, d) => rates(d));
    expect(converted.amount.toNumber()).toBe(18.03);
    expect(converted.originalAmount?.toNumber()).toBe(12.5);
    expect(converted.fxRate?.toNumber()).toBe(1.4426);
    const refund = amountInCad({ ...row, amount: money(-12.5), ...usd }, (_, d) => rates(d));
    expect(refund.amount.toNumber()).toBe(-18.03);
  });

  it("counts nothing when there's no rate, instead of counting it as dollars", () => {
    const coins = { isoCurrencyCode: null, unofficialCurrencyCode: "BTC" };
    const converted = amountInCad({ ...row, ...coins }, () => null);
    expect(converted.amount.toNumber()).toBe(0);
    expect(converted.originalAmount?.toNumber()).toBe(12.5);
    expect(converted.fxRate).toBeNull();
  });
});

describe("balancesInCad", () => {
  const balances = { availableBalance: null, currentBalance: money(1000), limit: money(5000) };

  it("converts every balance the bank gave", () => {
    const result = balancesInCad({ ...usd, ...balances }, () => money(1.4), day("2026-12-24"));
    expect(result.balances.currentBalance?.toNumber()).toBe(1400);
    expect(result.balances.limit?.toNumber()).toBe(7000);
    expect(result.balances.availableBalance).toBeNull();
    expect(result.originals.originalCurrent?.toNumber()).toBe(1000);
  });

  it("leaves a balance out when there's no rate", () => {
    const result = balancesInCad({ ...usd, ...balances }, () => null, day("2026-12-24"));
    expect(result.balances.currentBalance).toBeNull();
    expect(result.originals.originalCurrent?.toNumber()).toBe(1000);
  });
});

describe("loadCadRates", () => {
  it("asks once per currency, for the days needed", async () => {
    getHistoricalCadRates.mockResolvedValue([FRIDAY]);
    const rates = await loadCadRates([
      { currency: "USD", day: day("2026-12-18") },
      { currency: "USD", day: day("2026-11-30") },
      { currency: null, day: day("2020-01-01") },
      { currency: "BTC", day: day("2020-01-01") },
    ]);
    expect(getHistoricalCadRates).toHaveBeenCalledTimes(1);
    expect(getHistoricalCadRates.mock.calls[0]).toEqual([
      "USD",
      { startDate: "2026-11-20", endDate: "2026-12-18" },
    ]);
    expect(rates("USD", day("2026-12-19"))?.toNumber()).toBe(1.4426);
    expect(rates("BTC", day("2026-12-19"))).toBeNull();
  });

  it("asks nobody when everything is in Canadian dollars", async () => {
    await loadCadRates([{ currency: null, day: day("2026-12-18") }]);
    expect(getHistoricalCadRates).not.toHaveBeenCalled();
  });
});
