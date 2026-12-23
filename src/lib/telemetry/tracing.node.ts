import { context, trace } from "@opentelemetry/api";
import { AsyncLocalStorageContextManager } from "@opentelemetry/context-async-hooks";
import { OTLPTraceExporter } from "@opentelemetry/exporter-trace-otlp-http";
import { resourceFromAttributes } from "@opentelemetry/resources";
import {
  BatchSpanProcessor,
  ParentBasedSampler,
  type ReadableSpan,
  type SpanExporter,
  TraceIdRatioBasedSampler,
  TracerProvider,
} from "@opentelemetry/sdk-trace";
import { PrismaInstrumentation } from "@prisma/instrumentation";

import { scrubAttributes, scrubText } from "@/lib/telemetry/scrub";

/** Wraps an exporter so nothing leaves without passing the scrubber. */
export class ScrubbingExporter implements SpanExporter {
  constructor(private readonly inner: SpanExporter) {}

  export(spans: ReadableSpan[], done: Parameters<SpanExporter["export"]>[1]) {
    this.inner.export(spans.map(scrubSpan), done);
  }

  forceFlush() {
    return this.inner.forceFlush?.() ?? Promise.resolve();
  }

  shutdown() {
    return this.inner.shutdown();
  }
}

export function scrubSpan(span: ReadableSpan): ReadableSpan {
  // Delegate to the original for everything except the fields that carry text.
  return Object.create(span, {
    name: { value: scrubText(span.name), enumerable: true },
    attributes: { value: scrubAttributes(span.attributes), enumerable: true },
    status: { value: { code: span.status.code }, enumerable: true },
    events: {
      value: span.events.map((event) => ({
        ...event,
        name: scrubText(event.name),
        attributes: scrubAttributes(event.attributes ?? {}),
      })),
      enumerable: true,
    },
  }) as ReadableSpan;
}

export function isTracingConfigured(): boolean {
  return Boolean(
    process.env.OTEL_EXPORTER_OTLP_ENDPOINT || process.env.OTEL_EXPORTER_OTLP_TRACES_ENDPOINT
  );
}

function sampleRatio(): number {
  const ratio = Number.parseFloat(process.env.OTEL_TRACES_SAMPLER_ARG ?? "");
  return ratio >= 0 && ratio <= 1 ? ratio : 1;
}

let started = false;

/**
 * Off unless an OTLP endpoint is configured, so by default nothing is collected
 * and nothing is sent. No propagator is registered on purpose: outgoing calls to
 * banks and market-data providers shouldn't carry our trace ids, and visitors
 * shouldn't be able to steer sampling with a header.
 */
export function startTracing() {
  if (started || !isTracingConfigured()) return;
  started = true;

  const provider = new TracerProvider({
    resource: resourceFromAttributes({
      "service.name": process.env.OTEL_SERVICE_NAME ?? "td-personal-finance-analysis",
      "deployment.environment.name": process.env.NODE_ENV ?? "development",
    }),
    sampler: new ParentBasedSampler({ root: new TraceIdRatioBasedSampler(sampleRatio()) }),
    spanProcessors: [
      new BatchSpanProcessor({
        exporter: new ScrubbingExporter(new OTLPTraceExporter()),
        scheduledDelayMillis: 2000,
      }),
    ],
  });

  context.setGlobalContextManager(new AsyncLocalStorageContextManager().enable());
  trace.setGlobalTracerProvider(provider);

  const prisma = new PrismaInstrumentation();
  prisma.setTracerProvider(provider);
  prisma.enable();

  // Next.js handles the signal and the exit; this only drains what's queued.
  process.once("SIGTERM", () => void provider.shutdown().catch(() => undefined));
}
