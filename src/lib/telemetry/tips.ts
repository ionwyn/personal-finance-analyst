import { ToolMethod } from "@prisma/client";
import { z } from "zod";

import { getAssignments } from "@/lib/experiments/experiments";
import { prisma } from "@/lib/prisma";
import { readConsent } from "@/lib/telemetry/consent";
import { DAY_MS } from "@/lib/telemetry/contract/events";
import { beatsPopular } from "@/lib/telemetry/contract/predictions";
import type { QueryResults } from "@/lib/telemetry/contract/queries";
import {
  suggestTool,
  TIP_AFTER,
  TOOL_IDS,
  TOOL_INPUT_DAYS,
  TOOL_INPUTS,
  type ToolId,
  type ToolWeights,
} from "@/lib/telemetry/contract/tools";
import { callPlatform } from "@/lib/telemetry/platform";

// ─── Suggesting something new ───────────────────────────────────────────────
// A tip on the dashboard about one part of the app the person has never opened. It goes
// by their own recorded page views, so whoever has tracking off never gets one.

const MODEL_ID = "live";

const weightsSchema = z.partialRecord(
  z.enum(TOOL_IDS),
  z.array(z.number()).length(TOOL_INPUTS.length + 1)
);

type Usage = { visits: number; since: Date | null; opened: string[]; recent: string[] };

/**
 * What to suggest to this person, or null. People in either half of the experiment get an
 * answer, because both are counted from the moment there is something to show.
 */
export async function getTip(userId: string, now = Date.now()): Promise<ToolId | null> {
  const [identity, assignments] = await Promise.all([
    prisma.telemetryIdentity.findUnique({ where: { userId } }),
    getAssignments(userId),
  ]);
  if (!identity || !readConsent(identity).enabled || identity.tipsOffAt) return null;
  if (!assignments["tool-tip"]) return null;

  const recently = new Date(now - TOOL_INPUT_DAYS * DAY_MS);
  const [[usage], model] = await Promise.all([
    prisma.$queryRaw<Usage[]>`
      SELECT count(DISTINCT "sessionId")::int AS visits,
             min("occurredAt") AS since,
             coalesce(array_agg(DISTINCT path), '{}') AS opened,
             coalesce(array_agg(DISTINCT path) FILTER (WHERE "occurredAt" >= ${recently}), '{}')
               AS recent
      FROM "UsageEvent"
      WHERE "actorId" = ${identity.actorId} AND name = 'page_view'`,
    prisma.toolModel.findUnique({ where: { id: MODEL_ID } }),
  ]);
  if (!usage.since || now - usage.since.getTime() < TIP_AFTER.days * DAY_MS) return null;
  if (usage.visits < TIP_AFTER.visits) return null;

  return suggestTool({
    opened: new Set(usage.opened),
    recent: new Set(usage.recent),
    // Empty if the list of tools has changed since. Then they are suggested in their own order.
    weights: weightsSchema.safeParse(model?.weights).data,
  });
}

/** No more tips for this person, until they turn tracking off and on again. */
export async function hideTips(userId: string) {
  await prisma.telemetryIdentity.updateMany({ where: { userId }, data: { tipsOffAt: new Date() } });
}

// ─── Learning what to suggest ───────────────────────────────────────────────

/** Weights that ignore what a person uses, and so put the most popular tool first. */
const byPopularity = (tools: QueryResults["nextTool"]["tools"]): ToolWeights =>
  Object.fromEntries(tools.map(({ id, usually }) => [id, [...TOOL_INPUTS.map(() => 0), usually]]));

/**
 * Fetches what the event platform has learned about real people. Its model is only used
 * if it found better tools than popularity did, in weeks it hadn't seen. Throws
 * `PlatformUnavailable` when the platform doesn't answer.
 */
export async function refreshToolModel(now = Date.now()): Promise<ToolMethod | null> {
  const { weights, test, tools, learnedFrom } = await callPlatform<QueryResults["nextTool"]>(
    "POST",
    "/v1/query",
    { name: "nextTool", dataset: "live", params: { to: now } },
    20_000
  );
  if (tools.length === 0) {
    // Too few people to go by.
    await prisma.toolModel.deleteMany();
    return null;
  }
  const model = beatsPopular(test)
    ? { method: ToolMethod.MODEL, weights }
    : { method: ToolMethod.POPULARITY, weights: byPopularity(tools) };
  const data = { ...model, learnedFrom: Math.round(learnedFrom) };
  await prisma.toolModel.upsert({
    where: { id: MODEL_ID },
    create: { id: MODEL_ID, ...data },
    update: data,
  });
  return model.method;
}

/** How tips are chosen right now. Null when there is too little to go by. */
export async function getToolMethod() {
  return prisma.toolModel.findUnique({
    where: { id: MODEL_ID },
    select: { method: true, updatedAt: true },
  });
}
