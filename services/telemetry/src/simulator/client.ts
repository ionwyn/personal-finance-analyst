import type { QueryName, QueryParams, QueryResults } from "@contract/queries";
import type { PlatformEvent } from "@contract/schema";
import { signRequest } from "@contract/signing";
import { setTimeout as sleep } from "node:timers/promises";

import { requireEnv } from "../platform";

export type Status = {
  events: number;
  people: number;
  lastEventAt: number;
  lastReceivedAt: number;
  waiting: number;
  deadLetters: number;
};

export function createGatewayClient() {
  const url = process.env.TELEMETRY_GATEWAY_URL || "http://127.0.0.1:8088";
  const key = requireEnv("TELEMETRY_SIMULATOR_KEY");

  async function call<T>(method: "GET" | "POST", path: string, payload?: object): Promise<T> {
    const body = payload ? JSON.stringify(payload) : "";
    for (let attempt = 1; ; attempt += 1) {
      try {
        const response = await fetch(url + path, {
          method,
          body: body || undefined,
          headers: signRequest(key, { method, path, body, client: "simulator" }),
        });
        if (response.ok) return (await response.json()) as T;
        // Trying again won't change a refusal.
        if (response.status < 500) throw new Refused(`${path} answered ${response.status}`);
        throw new Error(`${path} answered ${response.status}`);
      } catch (error) {
        if (error instanceof Refused || attempt === 8) throw error;
        await sleep(250 * 2 ** attempt);
      }
    }
  }

  return {
    async send(events: PlatformEvent[]) {
      const answer = await call<{ rejected: number }>("POST", "/v1/events", { events });
      if (answer.rejected > 0) throw new Error(`${answer.rejected} events broke the contract`);
    },
    ask: <N extends QueryName>(name: N, params: QueryParams<N>) =>
      call<QueryResults[N]>("POST", "/v1/query", { name, dataset: "sim", params }),
    erase: (actors: string[]) => call("POST", "/v1/erase", { actors }),
    reset: () => call("POST", "/v1/reset", {}),
    status: () => call<Status>("GET", "/v1/status"),
  };
}

class Refused extends Error {}
