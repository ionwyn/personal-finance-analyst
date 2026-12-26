import type { DashboardData } from "@/components/features/dashboard/types";
import type { CalendarData } from "@/lib/calendar/get-calendar-events";
import type { InvestmentDashboardData } from "@/lib/investments/types";
import {
  createLock,
  openLock,
  readCopy,
  sealCopy,
  type OfflineLock,
  type SealedCopy,
} from "@/lib/pwa/offline-lock";

const DB_NAME = "wyn-pwa";
/** Raise this when what's stored changes, and CACHE_NAME in public/sw.js with it. */
const DB_VERSION = 2;
const LOCK_STORE = "lock";
const COPY_STORE = "copies";
const LOCK_KEY = "lock";

export type OfflineSnapshotKind = "dashboard" | "holdings" | "calendar";

/** The only part of a copy that can be read without the passkey. */
export type OfflineSnapshotMeta = { kind: OfflineSnapshotKind; savedAt: string };

export type DashboardSnapshot = {
  totals: DashboardData["totals"];
  deltas: DashboardData["deltas"];
  insights: DashboardData["insights"];
  recentTransactions: DashboardData["recentTransactions"];
  categorySpendMTD: DashboardData["categorySpendMTD"];
  categorySpend30d: DashboardData["categorySpend30d"];
  investmentSummary: Pick<
    DashboardData["investments"]["summary"],
    | "portfolioCAD"
    | "netWorthCAD"
    | "cashCAD"
    | "plCAD"
    | "plPct"
    | "positionCount"
    | "lastSync"
    | "status"
  >;
  lastSyncAt: string | null;
};

export type HoldingsSnapshot = {
  summary: Pick<
    InvestmentDashboardData["summary"],
    | "portfolioCAD"
    | "netWorthCAD"
    | "cashCAD"
    | "plCAD"
    | "plPct"
    | "positionCount"
    | "lastSync"
    | "status"
  >;
  holdings: Array<{
    symbol: string;
    description: string;
    currency: string;
    units: number;
    mvCAD: number;
    plCAD: number | null;
    plPct: number | null;
  }>;
  cashBalances: InvestmentDashboardData["cashBalances"];
  allocByType: InvestmentDashboardData["allocByType"];
  allocByCcy: InvestmentDashboardData["allocByCcy"];
};

export type CalendarSnapshot = {
  window: CalendarData["window"];
  todayISO: string;
  counts: CalendarData["counts"];
  confirmedThrough: string | null;
  upcomingEvents: Array<CalendarData["eventsByDay"][string][number] & { date: string }>;
  recentEvents: Array<CalendarData["eventsByDay"][string][number] & { date: string }>;
};

export type OfflineSnapshotData = {
  dashboard: DashboardSnapshot;
  holdings: HoldingsSnapshot;
  calendar: CalendarSnapshot;
};

type StoredCopy = OfflineSnapshotMeta & { sealed: SealedCopy };

export type OpenedSnapshots = {
  [K in OfflineSnapshotKind]?: { savedAt: string; data: OfflineSnapshotData[K] };
};

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === "undefined") {
      reject(new Error("IndexedDB is not available."));
      return;
    }

    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      // Version 1 kept copies that anyone holding the device could read.
      for (const name of [...db.objectStoreNames]) db.deleteObjectStore(name);
      localStorage.removeItem("wyn:pwa:offlineSnapshotsEnabled");
      localStorage.removeItem("wyn:pwa:offlineSnapshotsOwner");
      db.createObjectStore(LOCK_STORE);
      db.createObjectStore(COPY_STORE, { keyPath: "kind" });
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error("Could not open offline copies."));
  });
}

/** Runs `work` in one transaction. Its request's result, if any, is the answer. */
async function inDb<T>(
  mode: IDBTransactionMode,
  work: (stores: { lock: IDBObjectStore; copies: IDBObjectStore }) => IDBRequest<T> | void
): Promise<T | undefined> {
  const db = await openDb();
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction([LOCK_STORE, COPY_STORE], mode);
      const request = work({
        lock: tx.objectStore(LOCK_STORE),
        copies: tx.objectStore(COPY_STORE),
      });
      tx.oncomplete = () => resolve(request?.result);
      tx.onabort = () => reject(tx.error ?? new Error("Could not use offline copies."));
    });
  } finally {
    db.close();
  }
}

const labelOf = ({ kind, savedAt }: OfflineSnapshotMeta) => `${kind} ${savedAt}`;

/** The lock, or nothing when offline copies are off. */
export const getOfflineLock = () =>
  inDb<OfflineLock | undefined>("readonly", ({ lock }) => lock.get(LOCK_KEY));

const listCopies = async () =>
  (await inDb<StoredCopy[]>("readonly", ({ copies }) => copies.getAll())) ?? [];

/** Asks for a passkey. Without one that can lock them, copies stay off and nothing is saved. */
export async function turnOnOfflineCopies(owner: Pick<OfflineLock, "userId" | "passkeyDomain">) {
  const created = await createLock(owner);
  await inDb("readwrite", ({ lock, copies }) => {
    copies.clear();
    lock.put(created, LOCK_KEY);
  });
}

export async function turnOffOfflineCopies() {
  await inDb("readwrite", ({ lock, copies }) => {
    copies.clear();
    lock.clear();
  });
}

export async function saveOfflineSnapshot<K extends OfflineSnapshotKind>(
  kind: K,
  data: OfflineSnapshotData[K]
) {
  const lock = await getOfflineLock();
  if (!lock) return;

  const meta: OfflineSnapshotMeta = { kind, savedAt: new Date().toISOString() };
  const copy: StoredCopy = { ...meta, sealed: await sealCopy(lock, labelOf(meta), data) };
  await inDb("readwrite", ({ copies }) => copies.put(copy));
}

export async function listOfflineSnapshotMeta(): Promise<OfflineSnapshotMeta[]> {
  return (await listCopies())
    .map(({ kind, savedAt }) => ({ kind, savedAt }))
    .sort((a, b) => b.savedAt.localeCompare(a.savedAt));
}

/** Asks for the passkey. Takes the lock, because reading it first would lose the click. */
export async function openOfflineSnapshots(lock: OfflineLock): Promise<OpenedSnapshots> {
  const privateKey = await openLock(lock);
  const copies = await Promise.all(
    (await listCopies()).map(async (copy) => {
      const data = await readCopy(privateKey, labelOf(copy), copy.sealed);
      return [copy.kind, { savedAt: copy.savedAt, data }];
    })
  );
  return Object.fromEntries(copies) as OpenedSnapshots;
}

/** Deletes the copies but leaves the setting on. */
export async function clearOfflineSnapshots() {
  await inDb("readwrite", ({ copies }) => copies.clear());
}

/** Called when someone signs in. Another person's copies are deleted, and their lock with them. */
export async function claimOfflineSnapshots(userId: string) {
  const lock = await getOfflineLock();
  if (lock && lock.userId !== userId) await turnOffOfflineCopies();
}

export function buildDashboardSnapshot(data: DashboardData): DashboardSnapshot {
  const lastSyncAt =
    data.plaidItems
      .map((p) => p.lastSyncAt)
      .filter((value): value is string => Boolean(value))
      .sort()
      .pop() ?? data.investments.summary.lastSync;

  return {
    totals: data.totals,
    deltas: data.deltas,
    insights: data.insights,
    recentTransactions: data.recentTransactions,
    categorySpendMTD: data.categorySpendMTD,
    categorySpend30d: data.categorySpend30d,
    investmentSummary: {
      portfolioCAD: data.investments.summary.portfolioCAD,
      netWorthCAD: data.investments.summary.netWorthCAD,
      cashCAD: data.investments.summary.cashCAD,
      plCAD: data.investments.summary.plCAD,
      plPct: data.investments.summary.plPct,
      positionCount: data.investments.summary.positionCount,
      lastSync: data.investments.summary.lastSync,
      status: data.investments.summary.status,
    },
    lastSyncAt,
  };
}

export function buildHoldingsSnapshot(data: InvestmentDashboardData): HoldingsSnapshot {
  return {
    summary: {
      portfolioCAD: data.summary.portfolioCAD,
      netWorthCAD: data.summary.netWorthCAD,
      cashCAD: data.summary.cashCAD,
      plCAD: data.summary.plCAD,
      plPct: data.summary.plPct,
      positionCount: data.summary.positionCount,
      lastSync: data.summary.lastSync,
      status: data.summary.status,
    },
    holdings: data.holdings.map((h) => ({
      symbol: h.symbol,
      description: h.description,
      currency: h.currency,
      units: h.units,
      mvCAD: h.mvCAD,
      plCAD: h.plCAD,
      plPct: h.plPct,
    })),
    cashBalances: data.cashBalances,
    allocByType: data.allocByType,
    allocByCcy: data.allocByCcy,
  };
}

export function buildCalendarSnapshot(data: CalendarData): CalendarSnapshot {
  const events = Object.entries(data.eventsByDay)
    .flatMap(([date, rows]) => rows.map((event) => ({ ...event, date })))
    .sort((a, b) => a.date.localeCompare(b.date));

  return {
    window: data.window,
    todayISO: data.todayISO,
    counts: data.counts,
    confirmedThrough: data.confirmedThrough,
    upcomingEvents: events.filter((event) => event.date >= data.todayISO).slice(0, 30),
    recentEvents: events
      .filter((event) => event.date < data.todayISO)
      .slice(-15)
      .reverse(),
  };
}
