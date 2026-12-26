import { addUtcDays, fromISODate, toISODate } from "@/lib/calendar/dates";
import { seededRandom } from "@/lib/seeded-random";

// ─── What someone's habits look like ────────────────────────────────────────
// Pure. Takes what was recorded and says what it shows, or that it's too early to say
// anything. Days are "YYYY-MM-DD" on the person's own calendar.

/** A stretch of time when habits were being recorded. `to` is null while it still is. */
export type Period = { from: string; to: string | null };

/** Was it on for the whole of this day? Otherwise nothing recorded doesn't mean nothing done. */
export const wasOnAllDay = (periods: Period[], day: string) =>
  periods.some(({ from, to }) => from < day && (to === null || day < to));

export function median(values: number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

const mean = (values: number[]) =>
  values.length === 0 ? 0 : values.reduce((sum, value) => sum + value, 0) / values.length;

// ─── Checking the portfolio ─────────────────────────────────────────────────

/** Opening it again this soon is still the same look. */
const SAME_CHECK_MS = 10 * 60_000;

export const MARKET_DAYS_NEEDED = 10;
/**
 * Below this, a gap is called real. Stricter than the usual 5%, because people come back
 * to this page again and again, and each look is another chance to be fooled by luck.
 */
const TOO_UNLIKELY = 0.01;

export type CheckHabit = {
  up: { days: number; perDay: number };
  down: { days: number; perDay: number };
  verdict: "too-early" | "no-difference" | "more-when-down" | "more-when-up";
};

/** How many separate looks there were on each day. */
export function checksPerDay(times: Date[], dayOf: (time: Date) => string): Map<string, number> {
  const perDay = new Map<string, number>();
  let last = -Infinity;
  for (const time of [...times].sort((a, b) => a.getTime() - b.getTime())) {
    if (time.getTime() - last >= SAME_CHECK_MS) {
      const day = dayOf(time);
      perDay.set(day, (perDay.get(day) ?? 0) + 1);
    }
    last = time.getTime();
  }
  return perDay;
}

/**
 * Do they look more often on days the portfolio falls? `worth` follows the portfolio
 * without deposits and withdrawals. Days it didn't move, such as weekends, don't count.
 */
export function compareChecks(
  perDay: Map<string, number>,
  worth: { day: string; index: number }[],
  periods: Period[]
): CheckHabit {
  const up: number[] = [];
  const down: number[] = [];
  worth.forEach(({ day, index }, i) => {
    const change = i === 0 ? 0 : index - worth[i - 1].index;
    if (change === 0 || !wasOnAllDay(periods, day)) return;
    (change > 0 ? up : down).push(perDay.get(day) ?? 0);
  });

  const result = {
    up: { days: up.length, perDay: mean(up) },
    down: { days: down.length, perDay: mean(down) },
  };
  if (Math.min(up.length, down.length) < MARKET_DAYS_NEEDED) {
    return { ...result, verdict: "too-early" };
  }
  if (chanceOfGap(up, down) >= TOO_UNLIKELY) return { ...result, verdict: "no-difference" };
  return {
    ...result,
    verdict: result.down.perDay > result.up.perDay ? "more-when-down" : "more-when-up",
  };
}

/**
 * How often a gap this big turns up when the same days are dealt into two piles at
 * random (a permutation test). It needs no assumption about how often people look.
 */
export function chanceOfGap(a: number[], b: number[], rounds = 5_000): number {
  const all = [...a, ...b];
  const total = all.reduce((sum, value) => sum + value, 0);
  const gapFor = (sumA: number) => Math.abs(sumA / a.length - (total - sumA) / b.length);
  const seen = gapFor(a.reduce((sum, value) => sum + value, 0));

  // The same data has to give the same answer every time the page opens.
  const random = seededRandom(20260101);
  let asBig = 0;
  for (let round = 0; round < rounds; round++) {
    let sum = 0;
    for (let i = 0; i < a.length; i++) {
      const pick = i + Math.floor(random() * (all.length - i));
      [all[i], all[pick]] = [all[pick], all[i]];
      sum += all[i];
    }
    if (gapFor(sum) >= seen - 1e-9) asBig += 1;
  }
  return (asBig + 1) / (rounds + 1);
}

// ─── Before buying ──────────────────────────────────────────────────────────

/** How far back to look for reading about something they then bought. */
export const LOOK_BACK_DAYS = 14;
export const PURCHASES_NEEDED = 5;

export type Purchase = { symbol: string; day: string };

export type ResearchedPurchase = Purchase & {
  seconds: number;
  /** They didn't have it before. */
  isNew: boolean;
};

export type ResearchHabit = {
  purchases: ResearchedPurchase[];
  /** Usual time before buying something new, in seconds. Null while it's too early. */
  usual: number | null;
  newPurchases: number;
};

export function researchBeforeBuying(
  /** Every purchase ever, so that a first one can be told from a later one. */
  buys: Purchase[],
  research: { symbol: string; day: string; seconds: number }[],
  periods: Period[]
): ResearchHabit {
  const bought = new Set<string>();
  const seenToday = new Set<string>();
  const purchases: ResearchedPurchase[] = [];

  for (const { symbol, day } of [...buys].sort((a, b) => a.day.localeCompare(b.day))) {
    // One order is often filled in parts.
    const key = `${symbol} ${day}`;
    if (seenToday.has(key)) continue;
    seenToday.add(key);
    const isNew = !bought.has(symbol);
    bought.add(symbol);

    // Without the full two weeks before it, it can't be compared with the others.
    const start = shiftDay(day, -LOOK_BACK_DAYS);
    if (!periods.some(({ from, to }) => from <= start && (to === null || day <= to))) continue;
    const seconds = research
      .filter((visit) => visit.symbol === symbol && visit.day >= start && visit.day <= day)
      .reduce((sum, visit) => sum + visit.seconds, 0);
    purchases.push({ symbol, day, seconds, isNew });
  }

  const fresh = purchases.filter(({ isNew }) => isNew).map(({ seconds }) => seconds);
  return {
    purchases: purchases.reverse(),
    usual: fresh.length >= PURCHASES_NEEDED ? median(fresh) : null,
    newPurchases: fresh.length,
  };
}

// ─── From watching to buying ────────────────────────────────────────────────

export const WATCHED_NEEDED = 5;

export type Watched = {
  symbol: string;
  day: string;
  outcome: "bought" | "dropped" | "watching";
  /** Days until they bought or dropped it, or so far. */
  days: number;
};

export type WatchHabit = {
  watched: Watched[];
  bought: number;
  dropped: number;
  /** Null while it's too early. */
  usualDaysToBuy: number | null;
};

export function watchlistToPurchase(
  changes: { symbol: string; day: string; added: boolean }[],
  buys: Purchase[],
  today: string
): WatchHabit {
  const watched: Watched[] = [];
  changes.forEach(({ symbol, day, added }, i) => {
    if (!added) return;
    const later = changes.slice(i + 1).filter((change) => change.symbol === symbol);
    const next = later.find((change) => change.added)?.day;
    const dropped = later[0]?.added === false ? later[0].day : null;
    // Buying it still counts after taking it off the list, which many do on the same day.
    const bought = buys
      .filter((buy) => buy.symbol === symbol && buy.day >= day && (!next || buy.day < next))
      .map((buy) => buy.day)
      .sort()[0];
    const [outcome, end] = bought
      ? (["bought", bought] as const)
      : dropped
        ? (["dropped", dropped] as const)
        : (["watching", today] as const);
    watched.push({ symbol, day, outcome, days: dayCount(day, end) });
  });

  const bought = watched.filter(({ outcome }) => outcome === "bought");
  return {
    watched: watched.reverse(),
    bought: bought.length,
    dropped: watched.filter(({ outcome }) => outcome === "dropped").length,
    usualDaysToBuy:
      watched.length >= WATCHED_NEEDED ? median(bought.map(({ days }) => days)) : null,
  };
}

// ─── Being right ────────────────────────────────────────────────────────────

export const SURENESS = ["GUESS", "FAIRLY", "VERY"] as const;
export type Sureness = (typeof SURENESS)[number];
export const VERDICTS = ["RIGHT", "WRONG", "UNCLEAR"] as const;
export type Verdict = (typeof VERDICTS)[number];
export const ACTIONS = ["BUY", "SELL", "WAIT"] as const;
export type Action = (typeof ACTIONS)[number];

export const REVIEWS_NEEDED = 10;

export type Calibration = {
  /** Decisions they judged right or wrong. "Can't tell" says nothing either way. */
  judged: number;
  levels: { sureness: Sureness; judged: number; right: number }[];
};

/** Are they right more often when they feel surer? */
export function calibration(notes: { sureness: Sureness; verdict: Verdict | null }[]): Calibration {
  const judged = notes.filter(({ verdict }) => verdict === "RIGHT" || verdict === "WRONG");
  return {
    judged: judged.length,
    levels: SURENESS.map((sureness) => {
      const mine = judged.filter((note) => note.sureness === sureness);
      return {
        sureness,
        judged: mine.length,
        right: mine.filter(({ verdict }) => verdict === "RIGHT").length,
      };
    }),
  };
}

// ─── Days ───────────────────────────────────────────────────────────────────

const shiftDay = (day: string, by: number) => toISODate(addUtcDays(fromISODate(day), by));
const dayCount = (from: string, to: string) =>
  Math.max(0, Math.round((fromISODate(to).getTime() - fromISODate(from).getTime()) / 86_400_000));
