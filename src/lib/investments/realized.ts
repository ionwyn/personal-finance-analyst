import { isUnitAffectingEntry } from "./performance";

/** One row of the brokerage's history for a single security. */
export type ShareEntry = {
  accountId: string;
  /** YYYY-MM-DD */
  date: string;
  activityType: string;
  activitySubType: string | null;
  /** In is positive, out is negative. */
  units: number;
  /** In Canadian dollars. Paid is positive, received is negative. */
  cashCad: number | null;
};

export type RealizedGains = {
  sales: number;
  /** Null when the history doesn't show what the sold shares cost. */
  gainCad: number | null;
  costCad: number | null;
};

/** What an account holds, and what it paid. A null cost means the history doesn't say. */
type Pot = { units: number; cost: number | null };
type Transfer = { entry: ShareEntry; partner: ShareEntry };

const DAY_MS = 24 * 60 * 60 * 1000;
/** Shares can take a while to arrive at another brokerage. */
const TRANSFER_DAYS = 10;

const sameUnits = (a: number, b: number) =>
  Math.abs(a - b) <= Math.max(1e-6, Math.max(Math.abs(a), Math.abs(b)) * 1e-4);

const isTransfer = (entry: ShareEntry) => entry.activityType === "InternalSecurityTransfer";
const isSplit = (entry: ShareEntry) =>
  entry.activityType === "LegacyCorporateAction" && entry.activitySubType === "SPLIT";

/** Finds shares that left one of someone's accounts and arrived in another. */
function pairTransfers(entries: ShareEntry[]): Map<ShareEntry, Transfer> {
  const pairs = new Map<ShareEntry, Transfer>();
  const days = (a: ShareEntry, b: ShareEntry) =>
    Math.abs(Date.parse(a.date) - Date.parse(b.date)) / DAY_MS;

  for (const arrival of entries.filter((entry) => isTransfer(entry) && entry.units > 0)) {
    const departure = entries
      .filter(
        (entry) =>
          isTransfer(entry) &&
          entry.units < 0 &&
          !pairs.has(entry) &&
          entry.accountId !== arrival.accountId &&
          sameUnits(-entry.units, arrival.units) &&
          days(entry, arrival) <= TRANSFER_DAYS
      )
      .sort((a, b) => days(a, arrival) - days(b, arrival))[0];
    if (!departure) continue;
    pairs.set(arrival, { entry: arrival, partner: departure });
    pairs.set(departure, { entry: departure, partner: arrival });
  }
  return pairs;
}

/**
 * What was made or lost on shares that have been sold, from the brokerage's full history.
 *
 * Cost is the average per account in Canadian dollars at the time, which is how brokerages
 * and Canadian tax slips count it. A history that starts late, or that doesn't add up to
 * what's held today, can't say what the shares cost, so the answer is then "unknown" and
 * never a guess.
 */
export function realizedGains(
  history: ShareEntry[],
  heldUnits: ReadonlyMap<string, number>
): RealizedGains {
  const entries = history.filter((entry) => isUnitAffectingEntry(entry) && entry.units !== 0);
  const isSale = (entry: ShareEntry) => entry.activityType === "Trade" && entry.units < 0;
  const sales = entries.filter(isSale).length;
  if (sales === 0) return { sales, gainCad: 0, costCad: 0 };

  const pairs = pairTransfers(entries);
  // Shares can't arrive before they leave, whatever the two brokerages wrote down.
  const day = (entry: ShareEntry) => {
    const partner = entry.units < 0 ? pairs.get(entry)?.partner : undefined;
    return partner && partner.date < entry.date ? partner.date : entry.date;
  };
  // Within a day: what came in, then moves between accounts, then what went out.
  const rank = (entry: ShareEntry) => {
    if (pairs.has(entry)) return entry.units < 0 ? 1 : 2;
    return entry.units > 0 || isSplit(entry) ? 0 : 3;
  };
  const ordered = [...entries].sort((a, b) => day(a).localeCompare(day(b)) || rank(a) - rank(b));

  const pots = new Map<string, Pot>();
  const carried = new Map<ShareEntry, number | null>();
  const unknown: RealizedGains = { sales, gainCad: null, costCad: null };
  let gainCad = 0;
  let costCad = 0;

  for (const entry of ordered) {
    const pot = pots.get(entry.accountId) ?? { units: 0, cost: 0 };
    pots.set(entry.accountId, pot);

    // A split changes how many shares there are, not what was paid for them.
    if (isSplit(entry)) {
      pot.units += entry.units;
      continue;
    }

    if (entry.units > 0) {
      const partner = pairs.get(entry)?.partner;
      const cost = partner
        ? (carried.get(partner) ?? null)
        : entry.activityType === "StockDividend"
          ? (entry.cashCad ?? 0)
          : isTransfer(entry)
            ? null
            : entry.cashCad;
      pot.units += entry.units;
      pot.cost = pot.cost == null || cost == null ? null : pot.cost + cost;
      continue;
    }

    const out = -entry.units;
    if (out > pot.units && !sameUnits(out, pot.units)) return unknown;
    const all = sameUnits(out, pot.units);
    const cost = pot.cost == null ? null : all ? pot.cost : (pot.cost * out) / pot.units;

    if (isSale(entry)) {
      if (cost == null || entry.cashCad == null) return unknown;
      gainCad += -entry.cashCad - cost;
      costCad += cost;
    } else {
      carried.set(entry, cost);
    }
    // An empty account starts again, even if its earlier cost was unknown.
    pots.set(
      entry.accountId,
      all
        ? { units: 0, cost: 0 }
        : {
            units: pot.units - out,
            cost: pot.cost == null || cost == null ? null : pot.cost - cost,
          }
    );
  }

  const accounts = new Set([...pots.keys(), ...heldUnits.keys()]);
  for (const id of accounts) {
    if (!sameUnits(pots.get(id)?.units ?? 0, heldUnits.get(id) ?? 0)) return unknown;
  }
  return { sales, gainCad, costCad };
}
