// Runs only when TEST_DATABASE_URL points at a disposable, migrated database.
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

const databaseUrl = vi.hoisted(() => {
  const url = process.env.TEST_DATABASE_URL;
  if (url) process.env.DATABASE_URL = url;
  return url;
});

const mocks = vi.hoisted(() => ({ session: vi.fn() }));
vi.mock("next-auth", () => ({ getServerSession: mocks.session }));

import { PATCH } from "@/app/api/admin/experiments/[id]/route";
import type { AccessRole } from "@/lib/access/permissions";
import {
  changeExperiment,
  getAssignments,
  getExperimentStates,
} from "@/lib/experiments/experiments";
import { prisma } from "@/lib/prisma";
import { setConsent } from "@/lib/telemetry/consent";

const email = `experiments-${Date.now()}@example.test`;
const ID = "goal-ideas";

describe.skipIf(!databaseUrl)("experiments", () => {
  // Other tests start other experiments in the same database.
  const reset = () => prisma.experiment.deleteMany({ where: { id: ID } });
  beforeEach(reset);
  afterAll(async () => {
    await reset();
    await prisma.user.deleteMany({ where: { email } });
    await prisma.$disconnect();
  });

  it("starts, stops and starts again as a new run", async () => {
    expect(await changeExperiment(ID, { action: "ship" }, email)).toBe(false);
    expect(await changeExperiment(ID, { action: "start", share: 50 }, email)).toBe(true);
    expect(await changeExperiment(ID, { action: "start", share: 100 }, email)).toBe(false);
    expect((await getExperimentStates())[ID]).toMatchObject({
      status: "RUNNING",
      run: 1,
      share: 50,
      endedAt: null,
    });

    expect(await changeExperiment(ID, { action: "stop" }, email)).toBe(true);
    expect(await changeExperiment(ID, { action: "stop" }, email)).toBe(false);
    const stopped = (await getExperimentStates())[ID]!;
    expect(stopped.status).toBe("OFF");

    // Giving everyone the new version later doesn't change when the run ended.
    expect(await changeExperiment(ID, { action: "ship" }, email)).toBe(true);
    expect((await getExperimentStates())[ID]).toMatchObject({
      status: "ON",
      endedAt: stopped.endedAt,
    });

    expect(await changeExperiment(ID, { action: "start", share: 100 }, email)).toBe(true);
    expect((await getExperimentStates())[ID]).toMatchObject({ run: 2, endedAt: null });
  });

  it("counts two people pressing Start at once as one start", async () => {
    const start = () => changeExperiment(ID, { action: "start", share: 100 }, email);
    const results = await Promise.all([start(), start(), start()]);
    expect(results.filter(Boolean)).toHaveLength(1);
    expect((await getExperimentStates())[ID]!.run).toBe(1);
  });

  it("only includes people who agreed to tracking", async () => {
    const user = await prisma.user.create({ data: { email } });
    await changeExperiment(ID, { action: "start", share: 100 }, email);
    expect((await getAssignments(user.id))[ID]).toBeUndefined();
    await setConsent(user.id, true, "settings");
    expect((await getAssignments(user.id))[ID]).toMatchObject({ run: 1 });
    await setConsent(user.id, false, "settings");
    expect((await getAssignments(user.id))[ID]).toBeUndefined();
  });

  it("can only be changed by people who manage experiments", async () => {
    const send = async (
      role: AccessRole,
      id = ID,
      body: object = { action: "start", share: 100 }
    ) => {
      mocks.session.mockResolvedValue({ user: { email, role } });
      const request = new Request("http://localhost:3000/api/admin/experiments/x", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      return (await PATCH(request, { params: Promise.resolve({ id }) })).status;
    };
    expect(await send("MEMBER")).toBe(404);
    expect(await send("ANALYST")).toBe(404);
    expect((await getExperimentStates())[ID]).toBeUndefined();
    expect(await send("ADMIN", ID, { action: "start", share: 33 })).toBe(400);
    expect(await send("ADMIN", "nope")).toBe(404);
    expect(await send("ADMIN")).toBe(200);
    expect(await send("ADMIN")).toBe(409);
  });
});
