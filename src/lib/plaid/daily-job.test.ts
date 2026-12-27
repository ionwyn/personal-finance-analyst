import { SyncRunStatus } from "@prisma/client";
import { beforeEach, describe, expect, it, vi } from "vitest";

const banks = vi.hoisted(() => ({ take: vi.fn(), turn: vi.fn() }));
vi.mock("@/lib/plaid/sync", () => ({
  recoverStuckSyncRuns: async () => {},
  takeScheduledTurn: banks.turn,
}));
vi.mock("@/lib/prisma", () => ({ prisma: { $queryRaw: banks.take } }));

const later = vi.hoisted(() => ({
  convertWaiting: vi.fn(),
  deleteDeparted: vi.fn(),
  heartbeat: vi.fn(),
}));
vi.mock("@/lib/fx/cad", () => ({ convertWaiting: later.convertWaiting }));
vi.mock("@/lib/access/leaving", () => ({ deleteDeparted: later.deleteDeparted }));
vi.mock("@/lib/heartbeat", () => ({ sendHeartbeat: later.heartbeat }));
vi.mock("@/lib/auth/events", () => ({ pruneAuthRecords: async () => {} }));
vi.mock("@/lib/plaid/disconnect", () => ({ endPlaidAccess: async () => {} }));
vi.mock("@/lib/notifications/check", () => ({
  notifyEveryone: async () => {},
  pruneSentNotifications: async () => {},
}));
vi.mock("@/lib/rate-limit", () => ({ pruneRateLimits: async () => {} }));
vi.mock("@/lib/telemetry/platform", () => ({ isPlatformConfigured: () => false }));
vi.mock("@/lib/telemetry/tips", () => ({ refreshToolModel: async () => {} }));
vi.mock("@/lib/telemetry/usage", () => ({ pruneUsage: async () => {} }));

import { runDailyJob } from "./daily-job";
import { syncBanks } from "./daily-sync";

const fetchMock = vi.fn();
const start = { startedAt: "2026-12-27T09:00:00.000Z", part: 1, failed: false };
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** Banks waiting for their turn, as "workspace/bank". Taken in order, like the real query. */
function waiting(...names: string[]) {
  const left = names.map((id) => ({ id, tenantId: id.split("/")[0] }));
  banks.take.mockImplementation(async (_sql: unknown, _now: Date, _since: Date, busy: string[]) => {
    const index = left.findIndex((bank) => !busy.includes(bank.tenantId));
    return index < 0 ? [] : left.splice(index, 1);
  });
  return left;
}

beforeEach(() => {
  vi.stubEnv("CRON_SECRET", "secret");
  vi.stubEnv("APP_URL", "https://finance.example.test");
  vi.stubGlobal("fetch", fetchMock);
  fetchMock.mockReset().mockResolvedValue(new Response(null, { status: 202 }));
  later.convertWaiting.mockReset().mockResolvedValue(0);
  later.deleteDeparted.mockReset().mockResolvedValue(0);
  later.heartbeat.mockReset().mockResolvedValue(undefined);
  banks.turn.mockReset().mockImplementation(async (itemId: string) => {
    await wait(5);
    return { itemId, status: SyncRunStatus.SUCCESS };
  });
});

describe("syncBanks", () => {
  it("syncs a few workspaces at once, but one workspace's banks one after another", async () => {
    waiting(...["a", "b", "c", "d", "e", "f"].flatMap((name) => [`${name}/1`, `${name}/2`]));
    const now = new Map<string, number>();
    let most = 0;
    banks.turn.mockImplementation(async (itemId: string) => {
      const workspace = itemId.split("/")[0];
      expect(now.get(workspace) ?? 0, `${workspace} twice at once`).toBe(0);
      now.set(workspace, 1);
      most = Math.max(most, [...now.values()].filter(Boolean).length);
      await wait(5);
      now.set(workspace, 0);
      return { itemId, status: SyncRunStatus.SUCCESS };
    });
    expect(await syncBanks()).toHaveLength(12);
    expect(most).toBe(4);
  });

  it("stops taking banks when the time is up, and finishes the ones it has", async () => {
    const left = waiting("a/1", "b/1", "c/1", "a/2", "b/2");
    let up = false;
    banks.turn.mockImplementation(async (itemId: string) => {
      up = true;
      await wait(5);
      return { itemId, status: SyncRunStatus.SUCCESS };
    });
    const runs = await syncBanks({ isTimeUp: () => up });
    expect(runs.length + left.length).toBe(5);
    expect(runs.length).toBeGreaterThan(0);
    expect(left.length).toBeGreaterThan(0);
  });

  it("leaves out a bank that was removed meanwhile", async () => {
    waiting("a/1", "b/1");
    banks.turn.mockResolvedValueOnce(null);
    expect(await syncBanks()).toHaveLength(1);
  });
});

describe("runDailyJob", () => {
  it("cleans up and reports once every bank had its turn", async () => {
    waiting("a/1", "b/1");
    expect(await runDailyJob(start)).toEqual({ runs: 2, continues: false });
    expect(fetchMock).not.toHaveBeenCalled();
    expect(later.deleteDeparted).toHaveBeenCalledOnce();
    expect(later.heartbeat).toHaveBeenCalledExactlyOnceWith(undefined, true);
  });

  it("hands over when its time is up, and leaves the rest to the next part", async () => {
    waiting("a/1");
    expect(await runDailyJob(start, 0)).toEqual({ runs: 0, continues: true });
    const [address, request] = fetchMock.mock.calls[0];
    expect(address).toBe("https://finance.example.test/api/jobs/plaid-sync");
    expect(request.headers.authorization).toBe("Bearer secret");
    expect(JSON.parse(request.body)).toEqual({ ...start, part: 2 });
    expect(later.deleteDeparted).not.toHaveBeenCalled();
    expect(later.heartbeat).not.toHaveBeenCalled();
  });

  it("tells the monitor about a bank that failed in an earlier part", async () => {
    waiting("a/1");
    await runDailyJob({ ...start, part: 3, failed: true });
    expect(later.heartbeat).toHaveBeenCalledExactlyOnceWith(undefined, false);
  });

  it("passes a failure on to the next part", async () => {
    waiting("a/1");
    banks.turn.mockImplementation(async (itemId: string) => {
      await wait(30);
      return { itemId, status: SyncRunStatus.ERROR };
    });
    await runDailyJob(start, 20);
    expect(JSON.parse(fetchMock.mock.calls[0][1].body).failed).toBe(true);
  });

  it("still cleans up, and reports a failure, when it can't carry on", async () => {
    waiting("a/1");
    fetchMock.mockResolvedValue(new Response(null, { status: 508 }));
    expect(await runDailyJob(start, 0)).toEqual({ runs: 0, continues: false });
    expect(later.deleteDeparted).toHaveBeenCalledOnce();
    expect(later.heartbeat).toHaveBeenCalledExactlyOnceWith(undefined, false);
  });

  it("can't call itself forever", async () => {
    waiting("a/1");
    await runDailyJob({ ...start, part: 20 }, 0);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(later.heartbeat).toHaveBeenCalledExactlyOnceWith(undefined, false);
  });

  it("carries on cleaning up after a step that fails", async () => {
    waiting();
    later.convertWaiting.mockRejectedValue(new Error("offline"));
    await runDailyJob(start);
    expect(later.deleteDeparted).toHaveBeenCalledOnce();
    expect(later.heartbeat).toHaveBeenCalledExactlyOnceWith(undefined, true);
  });
});
