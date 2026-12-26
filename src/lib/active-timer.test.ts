import { describe, expect, it } from "vitest";

import { createActiveTimer } from "@/lib/active-timer";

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
