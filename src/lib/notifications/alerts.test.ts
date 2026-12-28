import { describe, expect, it, vi } from "vitest";

import type { Insight } from "@/lib/insights/rules";

vi.mock("@/lib/prisma", () => ({ prisma: {} }));

import { bankAlert, insightAlert } from "./alerts";
import { isDaytime } from "./check";
import { describeSecurityNews } from "./security";

const now = new Date("2026-12-27T17:00:00Z");
const daysAgo = (days: number) => new Date(now.getTime() - days * 86_400_000);
const bank = {
  id: "td",
  institutionName: "TD",
  errorCode: "ITEM_LOGIN_REQUIRED",
  lastSyncAt: daysAgo(1),
  createdAt: daysAgo(90),
};
const insight = (change: Partial<Insight>): Insight => ({
  key: "double_charge:t2",
  kind: "double_charge",
  tone: "alert",
  title: "Bistro may have charged you twice",
  detail: "Two charges of $64.20 around Dec 15.",
  href: "/app/transactions?q=Bistro",
  action: "Check the charges",
  ...change,
});
const ending = insight({
  key: "sync_ending:td:2027-01-04",
  kind: "sync_ending",
  title: "TD will stop updating around Jan 4",
  detail: "The bank wants you to sign in again.",
});

describe("what is worth interrupting someone for", () => {
  it("says at once when only they can fix a bank", () => {
    const alert = bankAlert(bank, now)!;
    expect(alert.plain.title).toBe("A bank needs you to sign in again");
    expect(alert.detailed.title).toBe("TD needs you to sign in again");
  });

  it("waits three days for a bank that may recover by itself", () => {
    const down = { ...bank, errorCode: "INSTITUTION_DOWN" };
    expect(bankAlert(down, now)).toBeNull();
    expect(bankAlert({ ...down, lastSyncAt: daysAgo(3) }, now)?.plain.title).toBe(
      "A bank has stopped updating"
    );
    // One that never worked, linked a moment ago.
    expect(bankAlert({ ...down, lastSyncAt: null, createdAt: now }, now)).toBeNull();
  });

  it("is the same news until the bank works again", () => {
    const first = bankAlert(bank, now)!.key;
    expect(bankAlert({ ...bank, errorCode: "ITEM_LOCKED" }, daysAgo(-2))!.key).toBe(first);
    expect(bankAlert({ ...bank, lastSyncAt: now }, now)!.key).not.toBe(first);
  });

  it("takes only a few of the dashboard's notes", () => {
    expect(insightAlert(insight({}))?.kind).toBe("doubleCharge");
    expect(insightAlert(ending)?.kind).toBe("bank");
    const low = { kind: "low_balance", key: "low_balance:zero:2026-12" } as const;
    expect(insightAlert(insight({ ...low, tone: "alert" }))?.kind).toBe("lowBalance");
    // Below their cushion, but not below zero.
    expect(insightAlert(insight({ ...low, tone: "watch" }))).toBeNull();
    expect(insightAlert(insight({ kind: "price_change" }))).toBeNull();
    // Banks that have stopped come from bankAlert, which knows why.
    expect(insightAlert(insight({ kind: "sync_problem" }))).toBeNull();
  });

  it("names nobody and no amount unless they asked for it", () => {
    const low = insight({
      kind: "low_balance",
      title: "Chequing could run out around Jan 10",
      detail: "The low point is about -$120 on Jan 11.",
    });
    const notes = [insight({}), low, ending].map(insightAlert);
    for (const alert of [bankAlert(bank, now), ...notes]) {
      const { title, body, path } = alert!.plain;
      expect(`${title} ${body} ${path}`).not.toMatch(/TD|Bistro|\$|\d/);
    }
    expect(insightAlert(insight({}))!.detailed).toMatchObject({
      title: "Bistro may have charged you twice",
      body: "Two charges of $64.20 around Dec 15.",
    });
  });
});

it("says which device a sign-in was on", () => {
  const phone = "Mozilla/5.0 (iPhone; CPU iPhone OS 19_0) Version/19.0 Safari/604.1";
  expect(describeSecurityNews("new-browser", phone).body).toContain("With Safari on iPhone,");
  expect(describeSecurityNews("passkey-added", null).body).toContain("with an unknown device.");
});

it("knows day from night where the person is", () => {
  const at = (time: string) => new Date(`2026-12-27T${time}:00Z`);
  expect(isDaytime(at("12:59"), "America/Toronto")).toBe(false);
  expect(isDaytime(at("13:00"), "America/Toronto")).toBe(true);
  expect(isDaytime(at("13:00"), "America/Vancouver")).toBe(false);
  expect(isDaytime(new Date("2026-12-28T01:59:00Z"), "America/Toronto")).toBe(true);
  expect(isDaytime(new Date("2026-12-28T02:00:00Z"), "America/Toronto")).toBe(false);
  expect(isDaytime(new Date("2026-12-28T05:00:00Z"), "America/Toronto")).toBe(false);
});

it("has a check in the daytime everywhere, whatever the season", () => {
  // The daily sync, and the two times in vercel.json. Each can start up to an hour late.
  for (const zone of Intl.supportedValuesOf("timeZone")) {
    for (const day of ["2026-07-01", "2026-12-27"]) {
      const works = ["09", "16", "00"].some((hour) =>
        [":00", ":30", ":59"].every((minute) =>
          isDaytime(new Date(`${day}T${hour}${minute}:00Z`), zone)
        )
      );
      expect(works, `${zone} on ${day}`).toBe(true);
    }
  }
});
