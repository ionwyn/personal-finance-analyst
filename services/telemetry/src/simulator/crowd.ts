import { DAY_MS } from "@contract/events";
import type { PlatformEvent } from "@contract/schema";

import { createRandom } from "./random";
import { createPerson, type Person, simulateSession } from "./simulate";
import { BASELINE, LIVE_INCIDENT, type PagePath } from "./world";

// ─── People who are here now ────────────────────────────────────────────────

const MINUTE = 60_000;

export const isIncident = (startedAt: number, at: number) => {
  const minute = ((at - startedAt) / MINUTE) % 60;
  return minute >= LIVE_INCIDENT.after && minute < LIVE_INCIDENT.after + LIVE_INCIDENT.lasts;
};

/**
 * A crowd that stays about the same size: as one person leaves, another arrives. The
 * number of arrivals follows from the size and how long a visit takes.
 */
export function createCrowd({ seed, size, start }: { seed: number; size: number; start: number }) {
  const random = createRandom(seed);
  const errorChance = (path: PagePath, at: number) =>
    path === LIVE_INCIDENT.path && isIncident(start, at) ? LIVE_INCIDENT.error : BASELINE.error;
  const visit = (person: Person, at: number) =>
    simulateSession(person, Math.floor((at - start) / DAY_MS), at, errorChance);

  const samples = Array.from({ length: 300 }, (_, i) => {
    const events = visit(createPerson(createRandom(seed + 1 + i)), start);
    return events[events.length - 1].at - start;
  });
  const visitLasts = samples.reduce((sum, ms) => sum + ms, 0) / samples.length;

  const regulars: Person[] = [];
  let planned: PlatformEvent[] = [];
  let nextArrival = start;
  const arrive = (at: number) => {
    const isBack = regulars.length > 0 && random.chance(0.3);
    const person = isBack
      ? regulars[random.int(0, regulars.length - 1)]
      : createPerson(createRandom(random.int(0, 2 ** 31)));
    if (!isBack && regulars.length < 5_000) regulars.push(person);
    planned.push(...visit(person, at));
    // Some open a second tab along the way.
    if (random.chance(0.15)) planned.push(...visit(person, at + random.between(0.5, 3) * MINUTE));
  };
  // Those who are here already when it begins.
  for (let i = 0; i < size; i += 1) arrive(start - random.next() * visitLasts);

  return {
    /** What happened since the last time this was called, in order. */
    until(now: number): PlatformEvent[] {
      while (nextArrival <= now) {
        arrive(nextArrival);
        nextArrival += -Math.log(1 - random.next()) * (visitLasts / size);
      }
      const due = planned.filter((event) => event.at <= now).sort((a, b) => a.at - b.at);
      planned = planned.filter((event) => event.at > now);
      return due;
    },
  };
}
