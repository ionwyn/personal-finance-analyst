import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createActiveTimer, createClickJudge, scrollDepth } from "@/lib/telemetry/signals";

describe("active time", () => {
  it("counts reading, but not a page left open", () => {
    const timer = createActiveTimer(30_000);
    timer.active(0);
    timer.active(20_000);
    expect(timer.take(3_600_000)).toBe(50);
  });

  it("doesn't count time in another tab", () => {
    const timer = createActiveTimer(30_000);
    timer.active(0);
    timer.pause(5_000);
    timer.active(25_000);
    expect(timer.take(28_000)).toBe(8);
  });

  it("starts again each time it is read", () => {
    const timer = createActiveTimer(30_000);
    timer.active(0);
    expect(timer.take(4_000)).toBe(4);
    expect(timer.take(4_000)).toBe(0);
    expect(timer.take(6_000)).toBe(2);
  });

  it("isn't fooled by a clock that goes backwards", () => {
    const timer = createActiveTimer(30_000);
    timer.active(10_000);
    timer.active(2_000);
    expect(timer.take(3_000)).toBe(1);
  });
});

it("measures scrolling in quarters", () => {
  expect(scrollDepth(800, 4_000)).toBe(0);
  expect(scrollDepth(2_000, 4_000)).toBe(50);
  expect(scrollDepth(3_997, 4_000)).toBe(100);
  expect(scrollDepth(900, 700)).toBe(100);
});

describe("clicks that do nothing", () => {
  const report = vi.fn();
  const button = { x: 100, y: 100, on: "button", promising: true } as const;

  beforeEach(() => vi.useFakeTimers());
  afterEach(() => {
    vi.useRealTimers();
    report.mockClear();
  });

  it("reports one as a dead click", () => {
    createClickJudge(report).click(button);
    vi.advanceTimersByTime(1_000);
    expect(report.mock.calls).toEqual([["dead_click", "button"]]);
  });

  it("reports three in the same spot as one rage click", () => {
    const judge = createClickJudge(report);
    for (let i = 0; i < 4; i += 1) {
      judge.click({ ...button, x: 100 + i * 3 });
      vi.advanceTimersByTime(300);
    }
    vi.advanceTimersByTime(1_000);
    expect(report.mock.calls).toEqual([["rage_click", "button"]]);
  });

  it("says nothing about quick clicks that each do something", () => {
    const judge = createClickJudge(report);
    for (let i = 0; i < 5; i += 1) {
      judge.click(button);
      judge.responded();
    }
    vi.advanceTimersByTime(5_000);
    expect(report).not.toHaveBeenCalled();
  });

  it("ignores a stray click on plain text, but not hammering it", () => {
    const judge = createClickJudge(report);
    const text = { x: 5, y: 5, on: "other", promising: false } as const;
    judge.click(text);
    vi.advanceTimersByTime(1_000);
    expect(report).not.toHaveBeenCalled();
    for (let i = 0; i < 3; i += 1) judge.click(text);
    vi.advanceTimersByTime(1_000);
    expect(report.mock.calls).toEqual([["rage_click", "other"]]);
  });

  it("judges a click elsewhere on its own", () => {
    const judge = createClickJudge(report);
    judge.click(button);
    judge.click({ x: 400, y: 400, on: "link", promising: true });
    judge.responded();
    expect(report.mock.calls).toEqual([["dead_click", "button"]]);
  });
});
