import { Valkey } from "iovalkey";
import { z } from "zod";

import type { Dataset } from "./platform";

// ─── Who is here now ────────────────────────────────────────────────────────
// Kept in Valkey, in memory only. Nothing here lasts longer than 30 quiet minutes.

const MINUTE = 60_000;
export const FORGET_AFTER = 30 * MINUTE;
/** Longer than a profile can still be on its way from Flink. */
const REMEMBER_ERASED_SECONDS = 2 * 60 * 60;

export const profileSchema = z.object({
  actor: z.uuid(),
  at: z.int().positive(),
  started: z.int().positive(),
  path: z.string().max(200),
  device: z.string().max(20),
  pages: z.int().min(0),
  troubles: z.int().min(0),
});
export type Profile = z.infer<typeof profileSchema>;

const keys = (dataset: Dataset) => ({
  /** Everyone, by when they last did something. */
  seen: `${dataset}:seen`,
  person: (actor: string) => `${dataset}:person:${actor}`,
  erased: (actor: string) => `${dataset}:erased:${actor}`,
});

export function createNow(url: string) {
  const valkey = new Valkey(url, { maxRetriesPerRequest: 2, connectTimeout: 2_000 });
  // Without a listener, losing the connection would end the process. Calls fail instead.
  valkey.on("error", () => {});

  async function drop(dataset: Dataset, actors: string[]) {
    const key = keys(dataset);
    await valkey
      .multi()
      .zrem(key.seen, ...actors)
      .del(...actors.map(key.person))
      .exec();
  }

  return {
    async save(dataset: Dataset, profiles: Profile[]) {
      const key = keys(dataset);
      const now = Date.now();
      // Only the last line about each person matters.
      const latest = new Map(profiles.map((profile) => [profile.actor, profile]));
      const fresh = [...latest.values()].filter(({ at }) => at > now - FORGET_AFTER);

      const work = valkey.multi().zremrangebyscore(key.seen, 0, now - FORGET_AFTER);
      for (const profile of fresh) {
        work.zadd(key.seen, profile.at, profile.actor);
        work.set(
          key.person(profile.actor),
          JSON.stringify(profile),
          "PXAT",
          profile.at + FORGET_AFTER
        );
      }
      await work.exec();
      if (fresh.length === 0) return;

      // Looked up after writing. Whoever is erased meanwhile is either on the list by
      // now, or their profile is deleted by `forget`.
      const actors = fresh.map(({ actor }) => actor);
      const erased = await valkey.mget(actors.map(key.erased));
      const gone = actors.filter((_, i) => erased[i] !== null);
      if (gone.length > 0) await drop(dataset, gone);
    },

    /** Everyone who did something since then. */
    async whoIsHere(dataset: Dataset, since: number): Promise<Profile[]> {
      const key = keys(dataset);
      const actors = await valkey.zrangebyscore(key.seen, since, "+inf");
      if (actors.length === 0) return [];
      const lines = await valkey.mget(actors.map(key.person));
      return lines.flatMap((line) => (line === null ? [] : [JSON.parse(line) as Profile]));
    },

    async forget(dataset: Dataset, actors: string[]) {
      const key = keys(dataset);
      const work = valkey.multi();
      for (const actor of actors) work.set(key.erased(actor), 1, "EX", REMEMBER_ERASED_SECONDS);
      await work.exec();
      await drop(dataset, actors);
    },

    /** Only for the simulator, when it starts over. */
    async clear(dataset: Dataset) {
      const actors = await valkey.zrange(keys(dataset).seen, 0, -1);
      if (actors.length > 0) await drop(dataset, actors);
    },

    close: () => valkey.disconnect(),
  };
}
export type Now = ReturnType<typeof createNow>;
