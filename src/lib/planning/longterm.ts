// ─── Long-term projection ───────────────────────────────────────────────────
// Everything is in today's dollars: returns are reduced by inflation up front, so
// "$1.2M in 25 years" means what $1.2M buys now.

export type LongTermInput = {
  startingAmount: number;
  monthlyContribution: number;
  annualSpending: number;
  annualReturnPct: number;
  inflationPct: number;
  withdrawalRatePct: number;
  years: number;
};

export type LongTermResult = {
  /** The amount that would cover `annualSpending` at the chosen withdrawal rate. */
  target: number;
  /** Per year, index 0 is today: the 10th, 50th and 90th percentile of outcomes. */
  bands: { year: number; low: number; middle: number; high: number }[];
  /** First year the middle outcome reaches the target, or null within the horizon. */
  yearsToTarget: number | null;
  /** Share of simulated futures at or above the target by each year. */
  chanceByYear: number[];
};

const PATHS = 800;
/** Yearly swings of a diversified, stock-heavy portfolio. Shown on the page. */
export const VOLATILITY_PCT = 12;

/** Small seeded generator (mulberry32): same inputs, same picture, every render. */
function seededRandom(seed: number) {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function normal(random: () => number) {
  return Math.sqrt(-2 * Math.log(1 - random())) * Math.cos(2 * Math.PI * random());
}

function percentile(sorted: number[], p: number) {
  return sorted[Math.min(sorted.length - 1, Math.floor(p * sorted.length))];
}

export function realReturn(annualReturnPct: number, inflationPct: number): number {
  return (1 + annualReturnPct / 100) / (1 + inflationPct / 100) - 1;
}

export function projectLongTerm(input: LongTermInput): LongTermResult {
  const growth = realReturn(input.annualReturnPct, input.inflationPct);
  const volatility = VOLATILITY_PCT / 100;
  // Log-normal yearly returns whose *average* equals the expected return.
  const variance = Math.log(1 + (volatility / (1 + growth)) ** 2);
  const drift = Math.log(1 + growth) - variance / 2;
  const yearly = input.monthlyContribution * 12;
  const target =
    input.withdrawalRatePct > 0 ? input.annualSpending / (input.withdrawalRatePct / 100) : 0;

  const random = seededRandom(20260101);
  const values = new Array<number>(PATHS).fill(input.startingAmount);
  const bands = [
    {
      year: 0,
      low: input.startingAmount,
      middle: input.startingAmount,
      high: input.startingAmount,
    },
  ];
  const reached = () => values.filter((value) => value >= target).length / PATHS;
  const chanceByYear = [reached()];

  for (let year = 1; year <= input.years; year += 1) {
    for (let path = 0; path < PATHS; path += 1) {
      const yearReturn = Math.exp(drift + Math.sqrt(variance) * normal(random));
      // Contributions arrive through the year, so on average they get half of it.
      values[path] = Math.max(0, values[path] * yearReturn + yearly * Math.sqrt(yearReturn));
    }
    const sorted = [...values].sort((a, b) => a - b);
    bands.push({
      year,
      low: percentile(sorted, 0.1),
      middle: percentile(sorted, 0.5),
      high: percentile(sorted, 0.9),
    });
    chanceByYear.push(reached());
  }

  const hit = bands.find((band) => band.middle >= target);
  return { target, bands, yearsToTarget: hit ? hit.year : null, chanceByYear };
}
