import { getServerSession } from "next-auth";
import { NextResponse } from "next/server";
import { z } from "zod";

import { OllamaUnavailableError } from "@/lib/assistant/ollama";
import { OpenAIUnavailableError } from "@/lib/assistant/openai";
import { createAssistantTurn } from "@/lib/assistant/pipeline";
import { authOptions } from "@/lib/auth";
import { parseJson } from "@/lib/http";
import { setLogContext, withRequestLogging } from "@/lib/logger";
import { validateRequestOrigin } from "@/lib/origin";
import { rateLimitRequest } from "@/lib/rate-limit";
import { resolveSessionTenant } from "@/lib/tenant";

export const dynamic = "force-dynamic";

const MAX_QUESTION_CHARS = 2000;
/** Enough of an earlier answer for the model to follow the conversation. */
const MAX_REMEMBERED_ANSWER_CHARS = 3000;

const bodySchema = z.object({
  messages: z
    .array(
      z.discriminatedUnion("role", [
        z.object({
          role: z.literal("user"),
          content: z.string().min(1).max(MAX_QUESTION_CHARS),
        }),
        z.object({
          role: z.literal("assistant"),
          // Answers with tables run long. Trim them; rejecting one would make
          // every later question in the conversation fail.
          content: z
            .string()
            .min(1)
            .max(100_000)
            .transform((text) => text.slice(0, MAX_REMEMBERED_ANSWER_CHARS)),
          evidence: z
            .string()
            .max(100_000)
            .transform((text) => text.slice(0, 20_000))
            .optional(),
        }),
      ])
    )
    .min(1)
    .max(20),
  mode: z.enum(["fact", "reasoning"]).default("fact"),
  model: z.enum(["local", "openai"]).default("local"),
  webSearch: z.boolean().default(false),
});

const EVIDENCE_SEP = "\x04";

function withEvidenceMetadata(
  stream: ReadableStream<Uint8Array>,
  evidence: string | undefined
): ReadableStream<Uint8Array> {
  if (!evidence) return stream;

  const reader = stream.getReader();
  const encoder = new TextEncoder();
  const frame = `${EVIDENCE_SEP}${Buffer.from(JSON.stringify({ evidence }), "utf8").toString("base64")}\n`;

  return new ReadableStream<Uint8Array>({
    async start(controller) {
      controller.enqueue(encoder.encode(frame));
      try {
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          controller.enqueue(value);
        }
        controller.close();
      } catch (error) {
        controller.error(error);
      }
    },
    cancel() {
      reader.cancel().catch(() => {});
    },
  });
}

export async function POST(request: Request) {
  return withRequestLogging(request, { route: "/api/assistant/chat" }, async () => {
    const limited = rateLimitRequest(request, {
      keyPrefix: "assistant:chat",
      limit: 20,
      windowMs: 60_000,
    });
    if (limited) return limited;

    const invalidOrigin = validateRequestOrigin(request);
    if (invalidOrigin) return invalidOrigin;

    const session = await getServerSession(authOptions);
    const { tenantId, tenantSlug } = await resolveSessionTenant(session);
    if (!tenantId) {
      return NextResponse.json({ error: "No tenant found" }, { status: 404 });
    }
    setLogContext({ tenantId });

    const parsed = await parseJson(request, bodySchema);
    if ("error" in parsed) return parsed.error;

    // Keep only the most recent turns to bound prompt size.
    const history = parsed.data.messages.slice(-12);
    const mode = parsed.data.mode;
    const model = parsed.data.model;
    const webSearch = model === "openai" && parsed.data.webSearch;
    if (!history.some((m) => m.role === "user")) {
      return NextResponse.json({ error: "No user message" }, { status: 400 });
    }

    try {
      const result = await createAssistantTurn({
        tenantId,
        tenantSlug,
        history,
        mode,
        model,
        webSearch,
      });
      return new Response(withEvidenceMetadata(result.stream, result.evidence), {
        headers: {
          "Content-Type": "text/plain; charset=utf-8",
          "Cache-Control": "no-store",
          "X-Accel-Buffering": "no",
        },
      });
    } catch (error) {
      if (error instanceof OllamaUnavailableError) {
        return NextResponse.json(
          { error: "The local AI model is unavailable. Is Ollama running?" },
          { status: 503 }
        );
      }
      if (error instanceof OpenAIUnavailableError) {
        return NextResponse.json({ error: error.message }, { status: 503 });
      }
      throw error;
    }
  });
}
