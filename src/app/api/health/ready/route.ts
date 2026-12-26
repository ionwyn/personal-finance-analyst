import { NextResponse } from "next/server";

import { AUTH_SETTINGS } from "@/lib/auth/settings";
import { getDeploymentMode } from "@/lib/env";
import { recordHealthCheck } from "@/lib/metrics";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const REQUIRED_ENV_VARS = ["DATABASE_URL", "CRON_SECRET"];
const DATABASE_TIMEOUT_MS = 2_000;

export async function GET() {
  const startedAt = performance.now();
  const required =
    getDeploymentMode() === "demo" ? REQUIRED_ENV_VARS : [...REQUIRED_ENV_VARS, ...AUTH_SETTINGS];
  const missingEnv = required.filter((name) => !process.env[name]);
  const database = await checkDatabase();
  const ok = missingEnv.length === 0 && database.ok;

  recordHealthCheck({
    check: "ready",
    durationSeconds: (performance.now() - startedAt) / 1000,
    result: ok ? "success" : "failure",
  });

  const isProd = process.env.NODE_ENV === "production";

  return NextResponse.json(
    {
      ok,
      status: ok ? "ready" : "not_ready",
      checks: {
        database,
        environment: {
          ok: missingEnv.length === 0,
          // Don't leak env var names in production
          ...(isProd ? {} : { missing: missingEnv }),
        },
      },
      timestamp: new Date().toISOString(),
    },
    { status: ok ? 200 : 503 }
  );
}

async function checkDatabase() {
  const startedAt = performance.now();

  try {
    await withTimeout(prisma.$queryRaw`SELECT 1`, DATABASE_TIMEOUT_MS);
    return {
      ok: true,
      latencyMs: Math.round(performance.now() - startedAt),
    };
  } catch {
    return {
      ok: false,
      latencyMs: Math.round(performance.now() - startedAt),
    };
  }
}

async function withTimeout<T>(promise: Promise<T>, timeoutMs: number) {
  let timeout: ReturnType<typeof setTimeout> | undefined;

  try {
    return await Promise.race([
      promise,
      new Promise<never>((_, reject) => {
        timeout = setTimeout(() => reject(new Error("Timed out")), timeoutMs);
      }),
    ]);
  } finally {
    if (timeout) clearTimeout(timeout);
  }
}
