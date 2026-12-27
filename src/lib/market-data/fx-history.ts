import { logger, safeError } from "@/lib/logger";
import { prisma } from "@/lib/prisma";

import type { HistoricalDateRange } from "./types";

const TTL_MS = 4 * 60 * 60 * 1000;
/** The longest the Bank of Canada goes without a new rate, over long weekends. */
const TOLERANCE_DAYS = 7;
const DAY_MS = 24 * 60 * 60 * 1000;
const TIMEOUT_MS = 10_000;

export type HistoricalFxPoint = {
  date: string;
  rate: number;
};

function dateTime(date: string): number {
  const time = Date.parse(`${date}T00:00:00.000Z`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isFinite(time)) {
    throw new Error(`Invalid historical FX date: ${date}`);
  }
  return time;
}

function withinDays(left: string, right: string, days: number): boolean {
  return Math.abs(dateTime(left) - dateTime(right)) <= days * DAY_MS;
}

async function fetchBankOfCanada(
  series: string,
  range: HistoricalDateRange
): Promise<HistoricalFxPoint[]> {
  const url = new URL(`https://www.bankofcanada.ca/valet/observations/${series}/json`);
  url.searchParams.set("start_date", range.startDate);
  url.searchParams.set("end_date", range.endDate);

  const response = await fetch(url, {
    cache: "no-store",
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!response.ok) {
    throw new Error(`Bank of Canada returned HTTP ${response.status} for ${series}`);
  }

  const body = (await response.json()) as {
    observations?: Array<{ d: string } & Record<string, { v?: string }>>;
  };
  return (body.observations ?? [])
    .map((observation) => ({
      date: observation.d ?? "",
      rate: Number(observation[series]?.v),
    }))
    .filter(
      (observation) =>
        /^\d{4}-\d{2}-\d{2}$/.test(observation.date) &&
        Number.isFinite(observation.rate) &&
        observation.rate > 0
    )
    .sort((left, right) => left.date.localeCompare(right.date));
}

async function cachedFx(seriesId: string, range: HistoricalDateRange) {
  return prisma.macroPoint.findMany({
    where: {
      seriesId,
      date: { gte: range.startDate, lte: range.endDate },
    },
    orderBy: { date: "asc" },
  });
}

/** Whether the saved rates reach across the whole range, without a hole in the middle. */
function covers(dates: string[], range: HistoricalDateRange) {
  const marks = [range.startDate, ...dates, range.endDate];
  return (
    dates.length > 0 && marks.every((d, i) => !i || withinDays(marks[i - 1], d, TOLERANCE_DAYS))
  );
}

/** How many Canadian dollars one unit of a currency was worth, for each business day in a range. */
export async function getHistoricalCadRates(
  currency: string,
  range: HistoricalDateRange
): Promise<HistoricalFxPoint[]> {
  dateTime(range.startDate);
  const end = dateTime(range.endDate);
  if (range.endDate < range.startDate) {
    throw new Error("Historical FX end date must not precede start date");
  }

  const series = `FX${currency}CAD`;
  const seriesId = `BOC_${series}`;
  let rows = await cachedFx(seriesId, range);
  const newest = rows.at(-1);
  // Old rates don't change, so only a range that reaches the last few days is asked for again.
  const settled = Date.now() - end > TOLERANCE_DAYS * DAY_MS;
  const fresh = settled || (newest && Date.now() - newest.fetchedAt.getTime() < TTL_MS);

  if (
    !fresh ||
    !covers(
      rows.map((row) => row.date),
      range
    )
  ) {
    try {
      const points = await fetchBankOfCanada(series, range);
      if (points.length > 0) {
        const fetchedAt = new Date();
        for (let offset = 0; offset < points.length; offset += 250) {
          const batch = points.slice(offset, offset + 250);
          await prisma.$transaction(
            batch.map((point) =>
              prisma.macroPoint.upsert({
                where: {
                  seriesId_date: { seriesId, date: point.date },
                },
                create: {
                  seriesId,
                  date: point.date,
                  value: point.rate,
                  fetchedAt,
                },
                update: { value: point.rate, fetchedAt },
              })
            )
          );
        }
        rows = await cachedFx(seriesId, range);
      }
    } catch (error) {
      logger.warn({ currency, error: safeError(error) }, "exchange rate refresh failed");
    }
  }

  return rows.map((row) => ({ date: row.date, rate: row.value.toNumber() }));
}

export function getHistoricalUsdCad(range: HistoricalDateRange): Promise<HistoricalFxPoint[]> {
  return getHistoricalCadRates("USD", range);
}
