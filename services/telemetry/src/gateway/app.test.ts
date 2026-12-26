import { QUERY_PARAMS, type QueryName } from "@contract/queries";
import { SIGNATURE_HEADERS, signRequest } from "@contract/signing";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { createGateway } from "./app";

const KEYS = { app: "app-key", simulator: "simulator-key" };
const NOW = 1_800_000_000_000;

const event = (extra: object = {}) => ({
  id: "3f0f4f0e-8f4b-4c39-9d3e-2a8f1c1f0a11",
  v: 2,
  actor: "7a1c1f0a-1111-4c39-9d3e-2a8f1c1f0a22",
  session: "0123456789abcdef0123456789abcdef",
  seq: 0,
  at: NOW - 1000,
  device: "desktop",
  name: "page_view",
  path: "/app/plan",
  props: {},
  ...extra,
});

const deps = {
  keys: KEYS,
  publish: vi.fn(async () => {}),
  erase: vi.fn(async () => {}),
  resetSimulation: vi.fn(async () => {}),
  status: vi.fn(async () => ({ events: 1 })),
  answer: vi.fn(async (_dataset: string, name: QueryName, params: unknown) =>
    name === "pipeline" ? {} : QUERY_PARAMS[name].parse(params)
  ),
  now: () => NOW,
};
const gateway = createGateway(deps);

function call(
  path: string,
  payload?: object,
  { client = "app", key = KEYS.app, at = NOW, headers = {} as Record<string, string> } = {}
) {
  const method = payload ? "POST" : "GET";
  const body = payload ? JSON.stringify(payload) : "";
  return gateway.request(path, {
    method,
    body: body || undefined,
    headers: { ...signRequest(key, { method, path, body, client }, at), ...headers },
  });
}

beforeEach(() => vi.clearAllMocks());

describe("who may call", () => {
  it("lets in a signed request and nobody else", async () => {
    expect((await call("/v1/status")).status).toBe(200);
    expect((await gateway.request("/v1/status")).status).toBe(401);
    expect((await call("/v1/status", undefined, { key: "wrong" })).status).toBe(401);
    expect((await call("/v1/status", undefined, { client: "constructor" })).status).toBe(401);
  });

  it("refuses an old request, and one whose content was changed", async () => {
    expect((await call("/v1/status", undefined, { at: NOW - 6 * 60_000 })).status).toBe(401);
    const signature = signRequest(
      KEYS.app,
      { method: "POST", path: "/v1/erase", body: "{}", client: "app" },
      NOW
    );
    const changed = await call("/v1/erase", { actors: [event().actor] }, { headers: signature });
    expect(changed.status).toBe(401);
    expect(deps.erase).not.toHaveBeenCalled();
  });

  it("refuses the simulator when it has no key", async () => {
    const closed = createGateway({ ...deps, keys: { app: KEYS.app } });
    const headers = signRequest(
      "",
      { method: "GET", path: "/v1/status", client: "simulator" },
      NOW
    );
    expect(headers[SIGNATURE_HEADERS.client]).toBe("simulator");
    expect((await closed.request("/v1/status", { headers })).status).toBe(401);
  });
});

describe("events", () => {
  it("queues good events under the person's id and leaves out bad ones", async () => {
    const answer = await call("/v1/events", {
      events: [
        event(),
        event({ props: { merchant: "Somewhere" } }),
        event({ path: "/app/portfolio/SHOP.TO" }),
        event({ name: "typed_text" }),
      ],
    });
    expect(await answer.json()).toEqual({ accepted: 1, rejected: 3 });
    expect(deps.publish).toHaveBeenCalledExactlyOnceWith([
      {
        topic: "events.live.v1",
        key: event().actor,
        value: JSON.stringify({ ...event(), received: NOW }),
      },
    ]);
  });

  it("puts the simulator's events elsewhere, whatever the request says", async () => {
    const simulator = { client: "simulator", key: KEYS.simulator };
    await call("/v1/events", { events: [event()], dataset: "live" }, simulator);
    expect(deps.publish).toHaveBeenCalledWith([
      expect.objectContaining({ topic: "events.sim.v1" }),
    ]);
  });

  it("asks the caller to keep its events when the queue is away", async () => {
    vi.spyOn(console, "log").mockImplementation(() => {});
    deps.publish.mockRejectedValueOnce(new Error("no broker"));
    expect((await call("/v1/events", { events: [event()] })).status).toBe(503);
  });
});

describe("questions", () => {
  const params = { days: 28, to: NOW };

  it("answers known ones with values that fit", async () => {
    expect((await call("/v1/query", { name: "pages", dataset: "live", params })).status).toBe(200);
    expect(deps.answer).toHaveBeenCalledWith("live", "pages", params);
    const refused = [
      { name: "DROP TABLE events", dataset: "live", params },
      { name: "pages", dataset: "system", params },
      { name: "pages", dataset: "live", params: { days: "28", to: NOW } },
      { name: "funnel", dataset: "live", params: { ...params, steps: [], withinHours: 24 } },
    ];
    for (const query of refused) expect((await call("/v1/query", query)).status).toBe(400);
  });

  it("keeps real people's data from the simulator", async () => {
    const simulator = { client: "simulator", key: KEYS.simulator };
    const ask = (dataset: string) =>
      call("/v1/query", { name: "pages", dataset, params }, simulator);
    expect((await ask("live")).status).toBe(403);
    expect(deps.answer).not.toHaveBeenCalled();
    expect((await ask("sim")).status).toBe(200);
  });
});

it("empties simulated data only, and only for the simulator", async () => {
  expect((await call("/v1/reset", {})).status).toBe(403);
  expect(deps.resetSimulation).not.toHaveBeenCalled();
  await call("/v1/reset", {}, { client: "simulator", key: KEYS.simulator });
  expect(deps.resetSimulation).toHaveBeenCalledOnce();
});
