import { NextResponse } from "next/server";
import { z } from "zod";

import { changeExperiment } from "@/lib/experiments/experiments";
import { parseJson, requirePermission } from "@/lib/http";
import { validateRequestOrigin } from "@/lib/origin";
import { rateLimitRequest } from "@/lib/rate-limit";
import { EXPERIMENT_IDS, SHARES } from "@/lib/telemetry/contract/experiments";

const bodySchema = z.discriminatedUnion("action", [
  z.strictObject({ action: z.literal("start"), share: z.literal([...SHARES]) }),
  z.strictObject({ action: z.literal("stop") }),
  z.strictObject({ action: z.literal("ship") }),
]);

/** Starts or stops an experiment, or gives everyone the new version. */
export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const limited = await rateLimitRequest(request, {
    keyPrefix: "admin:experiments",
    limit: 30,
    windowMs: 60_000,
  });
  if (limited) return limited;

  const invalidOrigin = validateRequestOrigin(request);
  if (invalidOrigin) return invalidOrigin;

  const auth = await requirePermission("experiments:manage");
  if ("error" in auth) return auth.error;

  const id = z.enum(EXPERIMENT_IDS).safeParse((await params).id);
  if (!id.success) return NextResponse.json({ error: "No such experiment." }, { status: 404 });
  const parsed = await parseJson(request, bodySchema);
  if ("error" in parsed) return parsed.error;

  if (await changeExperiment(id.data, parsed.data, auth.actor.email)) {
    return NextResponse.json({ ok: true });
  }
  return NextResponse.json(
    { error: "Someone already changed this. Reload the page." },
    { status: 409 }
  );
}
