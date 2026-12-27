import { SyncRunStatus } from "@prisma/client";
import { describe, expect, it } from "vitest";

import {
  STALE_AFTER_MS,
  bucketRunsByDay,
  classifyConnection,
  summarizeRuns,
  worstLevel,
} from "./health";

const now = new Date("2026-11-01T12:00:00Z");
const hoursAgo = (h: number) => new Date(now.getTime() - h * 60 * 60 * 1000);

function run(status: SyncRunStatus, startedHoursAgo: number, durationMs = 1000) {
  const startedAt = hoursAgo(startedHoursAgo);
  return { status, startedAt, completedAt: new Date(startedAt.getTime() + durationMs) };
}

describe("summarizeRuns", () => {
  it("counts outcomes, excludes skipped from success rate and duration", () => {
    const stats = summarizeRuns([
      run(SyncRunStatus.SUCCESS, 1, 2000),
      run(SyncRunStatus.ERROR, 5, 4000),
      run(SyncRunStatus.SKIPPED, 6, 99_000),
      run(SyncRunStatus.SUCCESS, 30, 3000),
    ]);
    expect(stats).toMatchObject({ total: 4, success: 2, error: 1, skipped: 1 });
    expect(stats.successRate).toBeCloseTo(2 / 3);
    expect(stats.avgDurationMs).toBe(3000);
    expect(stats.lastSuccessAt).toBe(hoursAgo(1).toISOString());
    expect(stats.lastErrorAt).toBe(hoursAgo(5).toISOString());
  });

  it("returns null rate when nothing completed", () => {
    expect(summarizeRuns([]).successRate).toBeNull();
  });
});

describe("classifyConnection", () => {
  const healthyStats = summarizeRuns([run(SyncRunStatus.SUCCESS, 2)]);

  it("flags ERROR status above everything else", () => {
    expect(
      classifyConnection({ status: "ERROR", lastSyncAt: hoursAgo(1), stats: healthyStats, now })
        .level
    ).toBe("error");
  });

  it("asks for attention when someone has to sign in again, now or soon", () => {
    const recent = { lastSyncAt: hoursAgo(1), stats: healthyStats, now };
    const signedOut = [
      classifyConnection({ status: "IDLE", disabled: true, ...recent }),
      classifyConnection({ status: "DISABLED", ...recent }),
      classifyConnection({ status: "DISCONNECTED", ...recent }),
    ];
    for (const { level, reason } of signedOut) {
      expect(level).toBe("error");
      expect(reason).toContain("your history stays");
    }
    const soon = new Date("2026-11-06T12:00:00Z");
    expect(classifyConnection({ status: "IDLE", disconnectsAt: soon, ...recent })).toEqual({
      level: "error",
      reason: "Stops updating around Nov 6 unless you sign in again",
    });
  });

  it("is stale when never synced or past the threshold", () => {
    expect(
      classifyConnection({ status: "IDLE", lastSyncAt: null, stats: healthyStats, now }).level
    ).toBe("stale");
    const old = new Date(now.getTime() - STALE_AFTER_MS - 1);
    expect(
      classifyConnection({ status: "IDLE", lastSyncAt: old, stats: healthyStats, now })
    ).toEqual({
      level: "stale",
      reason: "No successful sync in 1d",
    });
  });

  it("is degraded when the latest run failed after the last success", () => {
    const stats = summarizeRuns([run(SyncRunStatus.SUCCESS, 10), run(SyncRunStatus.ERROR, 2)]);
    expect(classifyConnection({ status: "IDLE", lastSyncAt: hoursAgo(10), stats, now }).level).toBe(
      "degraded"
    );
  });

  it("is healthy once a success follows a failure", () => {
    const stats = summarizeRuns([
      run(SyncRunStatus.ERROR, 10),
      ...Array.from({ length: 5 }, (_, i) => run(SyncRunStatus.SUCCESS, i + 1)),
    ]);
    expect(classifyConnection({ status: "IDLE", lastSyncAt: hoursAgo(1), stats, now }).level).toBe(
      "healthy"
    );
  });
});

describe("bucketRunsByDay", () => {
  it("returns one cell per day ending today, ignoring older runs", () => {
    const cells = bucketRunsByDay(
      [
        run(SyncRunStatus.SUCCESS, 1),
        run(SyncRunStatus.ERROR, 2),
        run(SyncRunStatus.SUCCESS, 24 * 30),
      ],
      now,
      3
    );
    expect(cells.map((c) => c.day)).toEqual(["2026-10-30", "2026-10-31", "2026-11-01"]);
    expect(cells[2]).toMatchObject({ success: 1, error: 1 });
    expect(cells[0]).toMatchObject({ success: 0, error: 0 });
  });
});

describe("worstLevel", () => {
  it("picks the most severe level", () => {
    expect(worstLevel(["healthy", "stale", "disabled"])).toBe("stale");
    expect(worstLevel(["degraded", "error", "healthy"])).toBe("error");
    expect(worstLevel([])).toBe("healthy");
  });
});
