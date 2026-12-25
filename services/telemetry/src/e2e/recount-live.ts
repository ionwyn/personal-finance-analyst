import type { QueuedEvent } from "../platform";
import type { AlertMinute, Visit } from "../store";

// ─── What Flink should find, worked out the slow way ────────────────────────
// Only for tests. Looks at all events at once, in the order they happened, which is the
// luxury that something working on a stream doesn't have.

const MINUTE = 60_000;
const TROUBLES = ["error_seen", "rage_click", "dead_click"];

/** Each event once, and only those that arrived within 15 minutes. */
export function timely(messages: QueuedEvent[]) {
  const byId = new Map<string, QueuedEvent>();
  for (const message of messages) {
    if (message.received - message.at <= 15 * MINUTE) byId.set(message.id, message);
  }
  return [...byId.values()].sort((a, b) => a.at - b.at);
}

export function visits(messages: QueuedEvent[]): Visit[] {
  const found: Visit[] = [];
  for (const mine of Map.groupBy(timely(messages), (event) => event.actor).values()) {
    const groups: QueuedEvent[][] = [];
    for (const event of mine) {
      const last = groups.at(-1);
      if (last && event.at - last.at(-1)!.at <= 30 * MINUTE) last.push(event);
      else groups.push([event]);
    }
    for (const group of groups) {
      const count = (test: (event: QueuedEvent) => boolean) => group.filter(test).length;
      found.push({
        actor: group[0].actor,
        started: group[0].at,
        ended: group.at(-1)!.at,
        tabs: new Set(group.map((event) => event.session)).size,
        pages: count((event) => event.name === "page_view"),
        events: group.length,
        troubles: count((event) => TROUBLES.includes(event.name)),
        seconds: group.reduce((sum, event) => sum + Number(event.props.seconds ?? 0), 0),
      });
    }
  }
  return found;
}

export function alerts(messages: QueuedEvent[], path: string): AlertMinute[] {
  const events = timely(messages).filter((event) => event.path === path);
  const found: AlertMinute[] = [];
  const first = Math.floor(events[0].at / MINUTE) * MINUTE;
  for (let end = first; end <= events.at(-1)!.at + 10 * MINUTE; end += MINUTE) {
    const within = (minutes: number) =>
      events.filter((event) => event.at >= end - minutes * MINUTE && event.at < end);
    const now = within(10);
    const all = within(70);
    const count = (list: QueuedEvent[], name: string) => list.filter((e) => e.name === name).length;
    const views = count(now, "page_view");
    const viewsBefore = count(all, "page_view") - views;
    for (const name of TROUBLES) {
      const times = count(now, name);
      const before = count(all, name) - times;
      if (times < 5 || times / Math.max(views, 1) <= (3 * (before + 1)) / (viewsBefore + 1))
        continue;
      found.push({
        minute: end,
        kind: name === "error_seen" ? "error" : name,
        path,
        times,
        people: new Set(now.filter((e) => e.name === name).map((e) => e.actor)).size,
        views,
        usual: (before / Math.max(viewsBefore, 1)) * views,
      });
    }
  }
  return found;
}
