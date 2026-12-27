import { Prisma } from "@prisma/client";

import { addUtcDays, toISODate } from "@/lib/calendar/dates";
import { getHistoricalCadRates } from "@/lib/market-data";
import { recomputeCycleTotals } from "@/lib/cycles/recomputeTotals";
import { prisma } from "@/lib/prisma";

/**
 * Bank money in Canadian dollars. Balances and transactions are converted when they're saved,
 * so whatever adds them up is right without having to think about it. What the bank said is kept
 * in the `original` columns, with the rate in `fxRate`:
 *
 * | Currency            | amount    | originalAmount | fxRate |
 * | CAD, or none given  | the same  | null           | null   |
 * | One with a rate     | converted | the bank's     | rate   |
 * | One without a rate  | 0         | the bank's     | null   |
 *
 * The last kind isn't counted, which is better than counting it as if it were dollars. Each sync
 * tries those again.
 */

/** Everything the Bank of Canada publishes a daily rate for. */
const WITH_RATES = new Set(
  "AUD BRL CHF CNY EUR GBP HKD IDR INR JPY KRW MXN MYR NOK NZD PEN SEK SGD THB TRY TWD USD ZAR".split(
    " "
  )
);

/** A rate this much older than the day it's for is no use. */
const MAX_AGE_DAYS = 31;
const DAY_MS = 24 * 60 * 60 * 1000;

type CurrencyCodes = { isoCurrencyCode: string | null; unofficialCurrencyCode: string | null };

/** The currency something is in, or null for Canadian dollars. */
export function foreignCurrency(codes: CurrencyCodes) {
  const code = (codes.isoCurrencyCode ?? codes.unofficialCurrencyCode ?? "CAD").toUpperCase();
  return code === "CAD" ? null : code;
}

/** The bank's own figure, for showing next to the converted one. Without a rate it isn't counted. */
export type OriginalMoney = { value: number; currency: string; rate: number | null };

export function originalMoney(
  row: CurrencyCodes & { fxRate: Prisma.Decimal | null },
  value: Prisma.Decimal | null
): OriginalMoney | null {
  const currency = foreignCurrency(row);
  if (!currency || !value) return null;
  return { value: value.toNumber(), currency, rate: row.fxRate?.toNumber() ?? null };
}

export type CadRates = (currency: string, day: Date) => Prisma.Decimal | null;

/** The rate on a day, or the last one before it: there are none at weekends and on holidays. */
export function rateLookup(points: { date: string; rate: number }[]) {
  const sorted = [...points].sort((a, b) => a.date.localeCompare(b.date));
  return (day: Date) => {
    const iso = toISODate(day);
    const point = sorted.filter((p) => p.date <= iso).at(-1) ?? sorted[0];
    if (!point) return null;
    const age = Math.abs(day.getTime() - Date.parse(`${point.date}T00:00:00.000Z`)) / DAY_MS;
    return age > MAX_AGE_DAYS ? null : new Prisma.Decimal(point.rate);
  };
}

/** Loads the rates for some amounts in one go. */
export async function loadCadRates(
  wanted: { currency: string | null; day: Date }[]
): Promise<CadRates> {
  const days = new Map<string, Date[]>();
  for (const { currency, day } of wanted) {
    if (currency && WITH_RATES.has(currency)) {
      days.set(currency, [...(days.get(currency) ?? []), day]);
    }
  }

  const lookups = new Map<string, ReturnType<typeof rateLookup>>();
  for (const [currency, list] of days) {
    const times = list.map((day) => day.getTime());
    const now = new Date();
    const last = new Date(Math.min(Math.max(...times), now.getTime()));
    const first = new Date(Math.min(...times, last.getTime()));
    const points = await getHistoricalCadRates(currency, {
      startDate: toISODate(addUtcDays(first, -10)),
      endDate: toISODate(last),
    });
    lookups.set(currency, rateLookup(points));
  }
  return (currency, day) => lookups.get(currency)?.(day) ?? null;
}

const toCents = (value: Prisma.Decimal) => value.toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);

/** The columns for a transaction's amount. */
export function amountInCad(
  row: CurrencyCodes & { amount: Prisma.Decimal; date: Date },
  rates: CadRates
) {
  const currency = foreignCurrency(row);
  if (!currency) return { amount: row.amount, originalAmount: null, fxRate: null };
  const fxRate = rates(currency, row.date);
  return {
    amount: fxRate ? toCents(row.amount.mul(fxRate)) : new Prisma.Decimal(0),
    originalAmount: row.amount,
    fxRate,
  };
}

type Balances = {
  availableBalance: Prisma.Decimal | null;
  currentBalance: Prisma.Decimal | null;
  limit: Prisma.Decimal | null;
};

/** The columns for an account's balances. */
export function balancesInCad(row: CurrencyCodes & Balances, rates: CadRates, day: Date) {
  const { availableBalance, currentBalance, limit } = row;
  const currency = foreignCurrency(row);
  if (!currency) {
    return {
      balances: { availableBalance, currentBalance, limit, fxRate: null },
      originals: { originalAvailable: null, originalCurrent: null },
    };
  }
  const fxRate = rates(currency, day);
  const convert = (value: Prisma.Decimal | null) =>
    value && fxRate ? toCents(value.mul(fxRate)) : null;
  return {
    balances: {
      availableBalance: convert(availableBalance),
      currentBalance: convert(currentBalance),
      limit: convert(limit),
      fxRate,
    },
    originals: { originalAvailable: availableBalance, originalCurrent: currentBalance },
  };
}

type Waiting = { currency: string; day: Date };

/**
 * Converts what's still waiting for a rate: everything saved before amounts were converted, and
 * anything whose rate couldn't be fetched at the time. Safe to run twice.
 */
export async function convertWaiting(tenantId?: string) {
  const inTenant = tenantId
    ? Prisma.sql`t."tenantId" = ${tenantId}`
    : Prisma.sql`t."tenantId" IS NOT NULL`;
  const waiting = Prisma.sql`t."fxRate" IS NULL AND ${inTenant}
    AND UPPER(COALESCE(t."isoCurrencyCode", t."unofficialCurrencyCode", 'CAD')) <> 'CAD'`;
  const code = Prisma.sql`UPPER(COALESCE(t."isoCurrencyCode", t."unofficialCurrencyCode"))`;

  const [transactions, snapshots, accounts] = await Promise.all([
    prisma.$queryRaw<Waiting[]>`
      SELECT DISTINCT ${code} AS "currency", date_trunc('day', t."date") AS "day"
      FROM "PlaidTransaction" t WHERE ${waiting}`,
    prisma.$queryRaw<Waiting[]>`
      SELECT DISTINCT ${code} AS "currency", date_trunc('day', t."capturedAt") AS "day"
      FROM "BalanceSnapshot" t WHERE ${waiting}`,
    prisma.$queryRaw<Waiting[]>`
      SELECT DISTINCT ${code} AS "currency", date_trunc('day', now() AT TIME ZONE 'UTC') AS "day"
      FROM "PlaidAccount" t WHERE ${waiting}`,
  ]);
  if (transactions.length + snapshots.length + accounts.length === 0) return;

  const rates = await loadCadRates([...transactions, ...snapshots, ...accounts]);
  const withRate = (rows: Waiting[]) => {
    const found = rows.flatMap((row) => {
      const rate = rates(row.currency, row.day);
      return rate ? [{ ...row, rate }] : [];
    });
    return Prisma.sql`unnest(
      ${found.map((row) => row.currency)}::text[],
      ${found.map((row) => toISODate(row.day))}::text[],
      ${found.map((row) => row.rate.toString())}::numeric[]
    ) AS r("currency", "day", "rate")`;
  };

  // Rates first, then whatever is left: there it has no rate, and must not count as dollars.
  const changed = await prisma.$queryRaw<{ tenantId: string; cycleId: string | null }[]>`
    UPDATE "PlaidTransaction" t SET
      "originalAmount" = COALESCE(t."originalAmount", t."amount"),
      "amount" = ROUND(COALESCE(t."originalAmount", t."amount") * r."rate", 2),
      "fxRate" = r."rate"
    FROM ${withRate(transactions)}
    WHERE ${waiting} AND ${code} = r."currency" AND to_char(t."date", 'YYYY-MM-DD') = r."day"
    RETURNING t."tenantId", t."cycleId"`;
  const uncounted = await prisma.$queryRaw<{ tenantId: string; cycleId: string | null }[]>`
    UPDATE "PlaidTransaction" t SET "originalAmount" = t."amount", "amount" = 0
    WHERE ${waiting} AND t."originalAmount" IS NULL
    RETURNING t."tenantId", t."cycleId"`;

  // Snapshots keep what the bank said in `raw`, so there's nothing to set aside.
  await prisma.$executeRaw`
    UPDATE "BalanceSnapshot" t SET
      "availableBalance" = ROUND(COALESCE((t."raw"->'balances'->>'available')::numeric, t."availableBalance") * r."rate", 2),
      "currentBalance" = ROUND(COALESCE((t."raw"->'balances'->>'current')::numeric, t."currentBalance") * r."rate", 2),
      "limit" = ROUND(COALESCE((t."raw"->'balances'->>'limit')::numeric, t."limit") * r."rate", 2),
      "fxRate" = r."rate"
    FROM ${withRate(snapshots)}
    WHERE ${waiting} AND ${code} = r."currency" AND to_char(t."capturedAt", 'YYYY-MM-DD') = r."day"`;
  await prisma.$executeRaw`
    UPDATE "BalanceSnapshot" t SET "availableBalance" = NULL, "currentBalance" = NULL, "limit" = NULL
    WHERE ${waiting} AND t."currentBalance" IS NOT NULL`;

  await prisma.$executeRaw`
    UPDATE "PlaidAccount" t SET
      "originalAvailable" = COALESCE(t."originalAvailable", t."availableBalance"),
      "originalCurrent" = COALESCE(t."originalCurrent", t."currentBalance"),
      "availableBalance" = ROUND(COALESCE(t."originalAvailable", t."availableBalance") * r."rate", 2),
      "currentBalance" = ROUND(COALESCE(t."originalCurrent", t."currentBalance") * r."rate", 2),
      "limit" = ROUND(t."limit" * r."rate", 2),
      "fxRate" = r."rate"
    FROM ${withRate(accounts)}
    WHERE ${waiting} AND ${code} = r."currency"`;
  await prisma.$executeRaw`
    UPDATE "PlaidAccount" t SET
      "originalAvailable" = t."availableBalance", "originalCurrent" = t."currentBalance",
      "availableBalance" = NULL, "currentBalance" = NULL, "limit" = NULL
    WHERE ${waiting} AND t."originalCurrent" IS NULL AND t."originalAvailable" IS NULL`;

  const cycles = new Map<string, Set<string>>();
  for (const { tenantId: owner, cycleId } of [...changed, ...uncounted]) {
    if (cycleId) cycles.set(owner, (cycles.get(owner) ?? new Set()).add(cycleId));
  }
  for (const [owner, ids] of cycles) await recomputeCycleTotals(owner, [...ids]);
}
