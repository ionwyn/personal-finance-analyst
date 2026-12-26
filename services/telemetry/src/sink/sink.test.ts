import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { type RawMessage, readMessages } from "./batch";
import { createBuffer } from "./buffer";
import { readDerived } from "./derived";

const good = {
  id: "3f0f4f0e-8f4b-4c39-9d3e-2a8f1c1f0a11",
  v: 2,
  actor: "7a1c1f0a-1111-4c39-9d3e-2a8f1c1f0a22",
  session: "0123456789abcdef0123456789abcdef",
  seq: 3,
  at: 1_800_000_000_000,
  device: "phone",
  name: "form_step",
  path: "/app/budgets",
  props: { form: "goal", step: "started" },
  received: 1_800_000_001_000,
};
const message = (value: unknown, topic = "events.live.v1"): RawMessage => ({
  topic,
  partition: 0,
  offset: 0n,
  value: Buffer.from(typeof value === "string" ? value : JSON.stringify(value)),
});

describe("reading messages", () => {
  it("turns an event into a row, by dataset", () => {
    const { rows, dead } = readMessages([message(good), message(good, "events.sim.v1")]);
    expect(dead).toEqual([]);
    expect(rows.get("sim")).toHaveLength(1);
    const { props, ...rest } = good;
    expect(rows.get("live")).toEqual([
      {
        ...rest,
        at: "2027-01-15 08:00:00.000",
        received: "2027-01-15 08:00:01.000",
        target: props.form,
        detail: props.step,
        value: 0,
        scroll: 0,
      },
    ]);
  });

  it("sets aside what it can't read and keeps the rest", () => {
    const { rows, dead } = readMessages([
      message("{"),
      message({ ...good, v: 99 }),
      message({ ...good, received: undefined }),
      message(good),
      message(good, "somewhere.else"),
    ]);
    expect(rows.get("live")).toHaveLength(1);
    expect(dead.map((letter) => letter.reason)).toEqual([
      "not JSON",
      "breaks the contract",
      "breaks the contract",
      "unknown topic",
    ]);
  });
});

describe("buffer", () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  const setUp = (write: (items: number[]) => Promise<void>) =>
    createBuffer<number>({ maxItems: 3, maxWaitMs: 100, sizeOf: () => 1, write });

  it("writes when full, or when the wait is over", async () => {
    const write = vi.fn(async () => {});
    const buffer = setUp(write);
    await buffer.add(1);
    await buffer.add(2);
    expect(write).not.toHaveBeenCalled();
    await buffer.add(3);
    expect(write).toHaveBeenLastCalledWith([1, 2, 3]);

    await buffer.add(4);
    await vi.advanceTimersByTimeAsync(100);
    expect(write).toHaveBeenLastCalledWith([4]);
    expect(write).toHaveBeenCalledTimes(2);
  });

  it("never has two writes going at once", async () => {
    let running = 0;
    let most = 0;
    const buffer = setUp(async () => {
      most = Math.max(most, (running += 1));
      await new Promise((resolve) => setTimeout(resolve, 500));
      running -= 1;
    });
    const all = Promise.all([1, 2, 3, 4, 5, 6, 7].map((n) => buffer.add(n)));
    await vi.advanceTimersByTimeAsync(3_000);
    await all;
    expect(most).toBe(1);
  });

  it("reports a write that failed in the background", async () => {
    const buffer = setUp(async () => {
      throw new Error("lost");
    });
    await buffer.add(1);
    await vi.advanceTimersByTimeAsync(100);
    await expect(buffer.add(2)).rejects.toThrow("lost");
  });
});

describe("reading what Flink sends", () => {
  const visit = {
    actor: good.actor,
    started: good.at,
    ended: good.at + 1_000,
    tabs: 2,
    pages: 3,
    events: 9,
    troubles: 0,
    seconds: 80,
  };
  const profile = { ...visit, at: good.at, path: "/app", device: "phone" };

  it("sorts messages by dataset and kind", () => {
    const { rows, dead } = readDerived([
      message(visit, "visits.sim.v1"),
      message(profile, "profiles.live.v1"),
    ]);
    expect(dead).toEqual([]);
    expect(rows.sim.visits).toEqual([visit]);
    expect(rows.live.profiles).toEqual([expect.objectContaining({ path: "/app", pages: 3 })]);
    expect(rows.live.visits).toEqual([]);
  });

  it("skips people Flink forgot and sets aside what it can't read", () => {
    const { rows, dead } = readDerived([
      { ...message("", "profiles.sim.v1"), value: null } as unknown as RawMessage,
      message({ ...visit, actor: "someone@example.com" }, "visits.sim.v1"),
      message("{", "alerts.sim.v1"),
      message(visit, "visits.other.v1"),
    ]);
    expect(Object.values(rows.sim).flat()).toEqual([]);
    expect(dead.map((letter) => letter.reason)).toEqual([
      "breaks the contract",
      "not JSON",
      "unknown topic",
    ]);
  });
});
