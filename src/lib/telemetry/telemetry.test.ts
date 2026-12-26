import { readdirSync } from "node:fs";
import path from "node:path";

import {
  InMemorySpanExporter,
  SimpleSpanProcessor,
  TracerProvider,
} from "@opentelemetry/sdk-trace";
import { describe, expect, it } from "vitest";

import { normalizePath } from "@/lib/telemetry/contract/paths";
import { scrubText } from "@/lib/telemetry/scrub";
import { ScrubbingExporter } from "@/lib/telemetry/tracing.node";

describe("normalizePath", () => {
  it("hides anything that isn't a known route segment", () => {
    expect(normalizePath("/app/portfolio/SHOP.TO")).toBe("/app/portfolio/[id]");
    expect(normalizePath("/app/transactions?q=clinic&amountMin=200")).toBe("/app/transactions");
    expect(normalizePath("/")).toBe("/");
  });

  it("knows every static segment in the app, so real routes stay readable", () => {
    // Nothing is recorded on the habits page, so its name has no business being readable.
    const isRoute = (name: string) => !name.startsWith("[") && name !== "habits";
    const walk = (dir: string): string[] =>
      readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
        entry.isDirectory() && isRoute(entry.name)
          ? [
              ...(entry.name.startsWith("(") ? [] : [entry.name]),
              ...walk(path.join(dir, entry.name)),
            ]
          : []
      );
    const unknown = walk("src/app").filter((name) => normalizePath(`/${name}`) !== `/${name}`);
    expect(unknown).toEqual([]);
  });
});

describe("trace scrubbing", () => {
  it("removes API keys, symbols and search text from URLs", () => {
    expect(scrubText("fetch GET https://api.example.org/series?api_key=SECRET&id=CPI")).toBe(
      "fetch GET https://api.example.org"
    );
    expect(scrubText("GET /app/transactions?q=clinic")).toBe("GET /app/transactions");
    expect(scrubText("GET /app/portfolio/[symbol]")).toBe("GET /app/portfolio/[symbol]");
  });

  it("applies to every exported span, its events and its status", async () => {
    const memory = new InMemorySpanExporter();
    const provider = new TracerProvider({
      spanProcessors: [new SimpleSpanProcessor({ exporter: new ScrubbingExporter(memory) })],
    });
    const span = provider.getTracer("test").startSpan("fetch GET https://x.test/a?token=SECRET");
    span.setAttribute("http.url", "https://x.test/quote/SHOP?token=SECRET");
    span.setAttribute("rows", 3);
    span.recordException(new Error("SECRET balance 1234"));
    span.setStatus({ code: 2, message: "SECRET" });
    span.end();
    await provider.forceFlush();

    const [exported] = memory.getFinishedSpans();
    expect(exported.name).toBe("fetch GET https://x.test");
    expect(exported.attributes).toEqual({ "http.url": "https://x.test", rows: 3 });
    expect(JSON.stringify([exported.events, exported.status])).not.toContain("SECRET");
    expect(exported.spanContext().traceId).toHaveLength(32);
  });
});
