import { NextResponse } from "next/server";
import { z } from "zod";

import { countQuestion } from "@/lib/assistant/daily-limit";
import { OllamaUnavailableError } from "@/lib/assistant/ollama";
import { OpenAIUnavailableError } from "@/lib/assistant/openai";
import {
  type AssistantMode,
  type AssistantModel,
  type AssistantTurnResult,
  createAssistantTurn,
} from "@/lib/assistant/pipeline";
import {
  AssistantStreamParser,
  encodeFrame,
  EVIDENCE_SEP,
  TRAILER_SEP,
} from "@/lib/assistant/stream-protocol";
import { clientAddress } from "@/lib/client-address";
import { parseJson } from "@/lib/http";
import { setLogContext, withRequestLogging } from "@/lib/logger";
import { recordAssistantPhase } from "@/lib/metrics";
import { validateRequestOrigin } from "@/lib/origin";
import { rateLimitRequest } from "@/lib/rate-limit";
import { getSession } from "@/lib/session";
import { resolveSessionTenant } from "@/lib/tenant";
import { inVisitorZone } from "@/lib/visitor-zone";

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

/**
 * Wrap the model's text with what the page needs around it: the evidence first,
 * and once the answer is complete, how its figures checked out.
 */
function withFrames(
  turn: AssistantTurnResult,
  mode: AssistantMode,
  backend: AssistantModel,
  startedAt: number,
  onNoAnswer: () => Promise<void>
): ReadableStream<Uint8Array> {
  const reader = turn.stream.getReader();
  const encoder = new TextEncoder();
  const decoder = new TextDecoder();
  const parser = new AssistantStreamParser(mode);
  const record = (phase: "first_token" | "total") =>
    recordAssistantPhase({
      phase,
      backend,
      durationSeconds: (performance.now() - startedAt) / 1000,
    });

  return new ReadableStream<Uint8Array>({
    async start(controller) {
      if (turn.evidence) {
        controller.enqueue(encoder.encode(encodeFrame(EVIDENCE_SEP, { evidence: turn.evidence })));
      }
      let first = true;
      try {
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          if (first) record("first_token");
          first = false;
          parser.push(decoder.decode(value, { stream: true }));
          controller.enqueue(value);
        }
        if (parser.content.trim()) {
          controller.enqueue(encoder.encode(encodeFrame(TRAILER_SEP, turn.review(parser.content))));
        }
        record("total");
        controller.close();
      } catch (error) {
        if (first) await onNoAnswer();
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
    const limited = await rateLimitRequest(request, {
      keyPrefix: "assistant:chat",
      limit: 20,
      windowMs: 60_000,
    });
    if (limited) return limited;

    const invalidOrigin = validateRequestOrigin(request);
    if (invalidOrigin) return invalidOrigin;

    const session = await getSession();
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

    // Only OpenAI's answers cost money. A model on this machine can be asked without limit.
    let giveBack = async () => {};
    if (model === "openai") {
      const person = session?.user.id ?? clientAddress(request.headers) ?? "unknown";
      const question = await countQuestion(person);
      if ("refused" in question)
        return NextResponse.json({ error: question.refused }, { status: 429 });
      giveBack = question.giveBack;
    }

    const startedAt = performance.now();
    try {
      const result = await inVisitorZone(() =>
        createAssistantTurn({ tenantId, tenantSlug, history, mode, model, webSearch })
      );
      return new Response(withFrames(result, mode, model, startedAt, giveBack), {
        headers: {
          "Content-Type": "text/plain; charset=utf-8",
          "Cache-Control": "no-store",
          "X-Accel-Buffering": "no",
        },
      });
    } catch (error) {
      await giveBack();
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
