import type { Instrumentation } from "next";

export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const { startTracing } = await import("@/lib/telemetry/tracing.node");
  startTracing();
}

/** One structured log line and one metric for every error Next.js catches. */
export const onRequestError: Instrumentation.onRequestError = async (error, request, context) => {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const [{ logger, safeError }, { recordServerError }] = await Promise.all([
    import("@/lib/logger"),
    import("@/lib/metrics"),
  ]);
  recordServerError({ route: context.routePath, type: context.routeType });
  logger.error(
    {
      // The route pattern, not `request.path`, which can hold search text.
      route: context.routePath,
      routeType: context.routeType,
      method: request.method,
      digest:
        typeof error === "object" && error !== null && "digest" in error
          ? String(error.digest)
          : undefined,
      error: safeError(error),
    },
    "server error"
  );
};
