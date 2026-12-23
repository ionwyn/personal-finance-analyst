import { type Attributes, type Span, SpanStatusCode, trace } from "@opentelemetry/api";

const TRACER = "finance-app";

/**
 * Run `work` inside a trace span. Costs next to nothing when tracing is off.
 *
 * Attributes are for sizes, counts and kinds. Never put amounts, merchants,
 * account names or question text in them.
 */
export async function withSpan<T>(
  name: string,
  attributes: Attributes,
  work: (span: Span) => Promise<T>
): Promise<T> {
  return trace.getTracer(TRACER).startActiveSpan(name, { attributes }, async (span) => {
    try {
      return await work(span);
    } catch (error) {
      // The type only: provider error messages can quote account details.
      span.setStatus({ code: SpanStatusCode.ERROR });
      span.setAttribute("error.type", error instanceof Error ? error.name : typeof error);
      throw error;
    } finally {
      span.end();
    }
  });
}

/** Ids that tie a log line to its trace. Empty when tracing is off. */
export function traceFields(): { trace_id?: string; span_id?: string } {
  const context = trace.getActiveSpan()?.spanContext();
  if (!context || !trace.isSpanContextValid(context)) return {};
  return { trace_id: context.traceId, span_id: context.spanId };
}
