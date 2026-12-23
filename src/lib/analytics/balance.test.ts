import { beforeEach, describe, expect, it, vi } from "vitest";

import { buildNetWorthHistory, computeBalanceDelta } from "@/lib/analytics/balance";

const accountTypes = new Map([
  ["chequing", "depository"],
  ["visa", "credit"],
]);
const today = new Date("2026-12-22T00:00:00Z");

function snap(accountId: string, at: string, currentBalance: number) {
  return { accountId, capturedAt: new Date(at), currentBalance };
}

function build(
  snapshots: ReturnType<typeof snap>[],
  extra: Partial<Parameters<typeof buildNetWorthHistory>[0]> = {}
) {
  return buildNetWorthHistory({
    snapshots,
    accountTypes,
    investments: null,
    currentInvestmentValue: 0,
    today,
    ...extra,
  });
}

describe("net worth history", () => {
  beforeEach(() => vi.stubEnv("APP_TIMEZONE", "UTC"));

  it("counts an account once when it is refreshed twice in a day", () => {
    const { history } = build([
      snap("chequing", "2026-12-20T08:00:00Z", 1000),
      snap("chequing", "2026-12-20T18:00:00Z", 1200),
    ]);
    expect(history).toEqual([{ iso: "2026-12-20", date: "Dec 20", balance: 1200 }]);
  });

  it("carries a balance over a day the bank did not sync", () => {
    const { history } = build([
      snap("chequing", "2026-12-20T08:00:00Z", 1000),
      snap("visa", "2026-12-20T08:00:00Z", 300),
      snap("visa", "2026-12-21T08:00:00Z", 350),
    ]);
    expect(history.map((p) => p.balance)).toEqual([700, 650]);
  });

  it("does not show a newly linked account as a gain", () => {
    const { history } = build([
      snap("chequing", "2026-12-20T08:00:00Z", 1000),
      snap("chequing", "2026-12-21T08:00:00Z", 1000),
      snap("visa", "2026-12-21T08:00:00Z", 400),
    ]);
    expect(history.map((p) => p.balance)).toEqual([600, 600]);
  });

  it("uses each day's portfolio value rather than today's", () => {
    const { history, investmentsHeldFlat } = build(
      [
        snap("chequing", "2026-12-17T08:00:00Z", 0),
        snap("chequing", "2026-12-19T08:00:00Z", 0),
        snap("chequing", "2026-12-20T08:00:00Z", 0),
        snap("chequing", "2026-12-22T08:00:00Z", 0),
      ],
      {
        currentInvestmentValue: 5000,
        investments: {
          inceptionDate: "2026-12-18",
          points: [
            { date: "2026-12-18", value: 4000 },
            { date: "2026-12-19", value: 4100 },
          ],
        },
      }
    );
    expect(history.map((p) => p.balance)).toEqual([0, 4100, 4100, 5000]);
    expect(investmentsHeldFlat).toBe(false);
  });

  it("says when investments are held flat for lack of history", () => {
    const { investmentsHeldFlat } = build([snap("chequing", "2026-12-20T08:00:00Z", 1)], {
      currentInvestmentValue: 5000,
    });
    expect(investmentsHeldFlat).toBe(true);
  });

  it("compares against a month ago, not the oldest snapshot on record", () => {
    const { history } = build([
      snap("chequing", "2026-07-01T08:00:00Z", 100),
      snap("chequing", "2026-11-21T08:00:00Z", 1000),
      snap("chequing", "2026-12-22T08:00:00Z", 1100),
    ]);
    expect(computeBalanceDelta(history, today)).toBeCloseTo(10);
  });
});
