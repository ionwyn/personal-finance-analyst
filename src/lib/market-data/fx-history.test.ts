import { beforeEach, describe, expect, it, vi } from "vitest";

const findMany = vi.hoisted(() => vi.fn());
const upsert = vi.hoisted(() => vi.fn());
vi.mock("@/lib/prisma", () => ({
  prisma: {
    macroPoint: { findMany, upsert },
    $transaction: (steps: Promise<unknown>[]) => Promise.all(steps),
  },
}));

import { getHistoricalCadRates } from "./fx-history";

const NOW = new Date("2026-12-27T15:00:00Z");
const saved = (...dates: string[]) =>
  dates.map((date) => ({ date, fetchedAt: new Date(0), value: { toNumber: () => 1.4 } }));
const fetchMock = vi.fn();

beforeEach(() => {
  vi.useFakeTimers({ now: NOW });
  vi.stubGlobal("fetch", fetchMock);
  fetchMock.mockReset().mockResolvedValue({
    ok: true,
    json: async () => ({ observations: [{ d: "2026-12-24", FXEURCAD: { v: "1.5350" } }] }),
  });
  findMany.mockReset().mockResolvedValue([]);
  upsert.mockReset().mockResolvedValue({});
});

const march = { startDate: "2026-03-02", endDate: "2026-03-20" };

describe("getHistoricalCadRates", () => {
  it("asks for the currency it was given, and saves the rates under it", async () => {
    await getHistoricalCadRates("EUR", { startDate: "2026-12-20", endDate: "2026-12-27" });
    expect(String(fetchMock.mock.calls[0][0])).toContain("/observations/FXEURCAD/json");
    expect(upsert.mock.calls[0][0].create).toMatchObject({
      seriesId: "BOC_FXEURCAD",
      date: "2026-12-24",
      value: 1.535,
    });
  });

  it("doesn't ask again for old rates it already has", async () => {
    findMany.mockResolvedValue(saved("2026-03-02", "2026-03-09", "2026-03-16", "2026-03-20"));
    expect(await getHistoricalCadRates("USD", march)).toHaveLength(4);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("asks when there's a hole in the middle of what it has", async () => {
    findMany.mockResolvedValue(saved("2026-03-02", "2026-03-20"));
    await getHistoricalCadRates("USD", march);
    expect(fetchMock).toHaveBeenCalledOnce();
  });

  it("makes do with what it has when the bank can't be reached", async () => {
    fetchMock.mockRejectedValue(new Error("offline"));
    findMany.mockResolvedValue(saved("2026-03-02"));
    expect(await getHistoricalCadRates("USD", march)).toEqual([{ date: "2026-03-02", rate: 1.4 }]);
  });
});
