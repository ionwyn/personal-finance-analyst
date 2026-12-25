import { platformEventSchema } from "@contract/schema";
import { describe, expect, it } from "vitest";

import { createCrowd } from "./crowd";
import { LIVE_INCIDENT } from "./world";

const MINUTE = 60_000;
const start = Date.parse("2026-12-25T12:00:00Z");

describe("a live crowd", () => {
  const crowd = createCrowd({ seed: 5, size: 200, start });
  const minutes = Array.from({ length: 40 }, (_, i) => crowd.until(start + (i + 1) * MINUTE));

  it("stays about as big as asked", () => {
    const visits = [...Map.groupBy(minutes.flat(), (event) => event.session).values()];
    for (const minute of [5, 15, 25]) {
      const at = start + minute * MINUTE;
      const here = visits.filter((visit) => visit[0].at <= at && visit[visit.length - 1].at >= at);
      const people = new Set(here.map((visit) => visit[0].actor)).size;
      expect(people).toBeGreaterThan(150);
      expect(people).toBeLessThan(270);
    }
  });

  it("sends everything once, in order and within the contract", () => {
    const events = minutes.flat();
    expect(new Set(events.map((event) => event.id)).size).toBe(events.length);
    for (const list of minutes.slice(1)) {
      expect(list.every((event, i) => i === 0 || event.at >= list[i - 1].at)).toBe(true);
    }
    for (const event of events.slice(0, 500)) platformEventSchema.parse(event);
  });

  it("breaks one page for a while", () => {
    const errors = (from: number, to: number) =>
      minutes
        .slice(from, to)
        .flat()
        .filter((event) => event.name === "error_seen" && event.path === LIVE_INCIDENT.path).length;
    const { after, lasts } = LIVE_INCIDENT;
    expect(errors(after, after + lasts)).toBeGreaterThan(10);
    expect(errors(0, after)).toBeLessThan(5);
  });
});
