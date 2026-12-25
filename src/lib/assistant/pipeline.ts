import { fetchAccountStatus, serializeAccountStatus } from "@/lib/assistant/accounts";
import { fetchSavingsAdvice, serializeSavingsAdvice } from "@/lib/assistant/advice";
import { buildFinancialContext } from "@/lib/assistant/context";
import { fetchBudgetStatus, serializeBudgetStatus } from "@/lib/assistant/budget";
import { fetchCashflowRunway, serializeCashflowRunway } from "@/lib/assistant/cashflow";
import { fetchCycleStatus, serializeCycleStatus } from "@/lib/assistant/cycle";
import {
  fetchInvestmentExposure,
  serializeInvestmentExposure,
} from "@/lib/assistant/investment-exposure";
import {
  fetchRecurringSpendStatus,
  serializeRecurringSpendStatus,
} from "@/lib/assistant/recurring";
import { whatsNext } from "@/lib/assistant/follow-ups";
import { checkFigures } from "@/lib/assistant/grounding";
import { fetchCashForecast, fetchCheckup, fetchDebtPayoff } from "@/lib/assistant/planning";
import { fetchSavingsGoalStatus, serializeSavingsGoalStatus } from "@/lib/assistant/savings";
import type { AnswerTrailer } from "@/lib/assistant/stream-protocol";
import {
  chatJSON,
  type ChatMessage,
  streamChatText,
  streamChatWithThinking,
} from "@/lib/assistant/ollama";
import { chatOpenAIJSON, streamOpenAIChat } from "@/lib/assistant/openai";
import {
  buildNarrationPrompt,
  buildPlanPrompt,
  buildReasoningNarrationPrompt,
} from "@/lib/assistant/prompt";
import {
  fetchCategoryHistory,
  fetchPeriodComparison,
  fetchScopedTransactions,
  fetchTopAggregates,
  PERIODS,
  PLAN_INTENTS,
  planSchema,
  serializeAggregateRows,
  serializeCategoryHistory,
  serializePeriodComparison,
  serializeRows,
  type AssistantPlan,
} from "@/lib/assistant/query";
import { getOllamaModelFact, getOllamaModelReasoning } from "@/lib/env";
import { appToday } from "@/lib/app-day";
import { toISODate } from "@/lib/calendar/dates";
import { logger, safeError } from "@/lib/logger";
import { recordAssistantPhase } from "@/lib/metrics";
import { withSpan } from "@/lib/telemetry/span";

export type AssistantMode = "fact" | "reasoning";
export type AssistantModel = "local" | "openai";

export type AssistantChatMessage = {
  role: "user" | "assistant";
  content: string;
  evidence?: string;
};

export type AssistantTurnResult = {
  stream: ReadableStream<Uint8Array>;
  evidence: string | undefined;
  /** Check a finished answer against the data it was given. */
  review: (answer: string) => AnswerTrailer;
  diagnostics: {
    planRaw?: string;
    plan?: AssistantPlan;
    planValid: boolean;
    evidenceKind?: string;
  };
};

/**
 * The plan's shape, for Ollama to enforce while the model writes it. Kept to
 * plain types so any version can follow it; planSchema does the real checking.
 */
const OLLAMA_PLAN_SCHEMA = {
  type: "object",
  required: ["intent"],
  properties: {
    intent: { type: "string", enum: [...PLAN_INTENTS] },
    filters: {
      type: "object",
      properties: {
        q: { type: "string" },
        category: { type: "string" },
        period: { type: "string", enum: [...PERIODS] },
        from: { type: "string" },
        to: { type: "string" },
        bucket: { type: "string", enum: ["spending", "income"] },
        amountMin: { type: "number" },
        amountMax: { type: "number" },
        targetAmount: { type: "number" },
      },
    },
  },
};

async function timed<T>(
  phase: "plan" | "evidence",
  backend: AssistantModel,
  work: () => Promise<T>
): Promise<T> {
  const start = performance.now();
  try {
    return await withSpan(`assistant.${phase}`, { "assistant.backend": backend }, work);
  } finally {
    recordAssistantPhase({
      phase,
      backend,
      durationSeconds: (performance.now() - start) / 1000,
    });
  }
}

async function fetchEvidenceForPlan(input: {
  tenantId: string;
  tenantSlug: string;
  currency: string;
  plan: AssistantPlan;
  priorEvidence: string | undefined;
}): Promise<{ evidence: string | undefined; evidenceKind?: string }> {
  const filters = input.plan.filters ?? {};

  if (input.plan.intent === "prove_previous_answer") {
    return {
      evidence: input.priorEvidence
        ? `PREVIOUS ANSWER EVIDENCE retained from the prior assistant turn:\n${input.priorEvidence}`
        : "PREVIOUS ANSWER EVIDENCE: none was retained for the prior assistant turn.",
      evidenceKind: "previous_answer",
    };
  }

  if (input.plan.intent === "transaction_list" || input.plan.intent === "merchant_breakdown") {
    const result = await fetchScopedTransactions(input.tenantSlug, filters);
    return { evidence: serializeRows(result, input.currency), evidenceKind: "transactions" };
  }

  if (input.plan.intent === "top_merchants" || input.plan.intent === "top_categories") {
    const kind = input.plan.intent === "top_merchants" ? "merchant" : "category";
    const result = await fetchTopAggregates(input.tenantSlug, filters, kind);
    return { evidence: serializeAggregateRows(result, input.currency), evidenceKind: kind };
  }

  if (input.plan.intent === "category_history") {
    const result = await fetchCategoryHistory(input.tenantSlug, filters);
    return {
      evidence: serializeCategoryHistory(result, input.currency),
      evidenceKind: "category_history",
    };
  }

  if (input.plan.intent === "period_comparison") {
    const result = await fetchPeriodComparison(input.tenantSlug, filters);
    return {
      evidence: serializePeriodComparison(result, input.currency),
      evidenceKind: "period_comparison",
    };
  }

  if (input.plan.intent === "budget_status") {
    const result = await fetchBudgetStatus(input.tenantId, filters);
    return {
      evidence: serializeBudgetStatus(result, input.currency),
      evidenceKind: "budget_status",
    };
  }

  if (input.plan.intent === "cycle_status") {
    const result = await fetchCycleStatus(input.tenantId);
    return {
      evidence: serializeCycleStatus(result, input.currency),
      evidenceKind: "cycle_status",
    };
  }

  if (input.plan.intent === "recurring_spend") {
    const result = await fetchRecurringSpendStatus(input.tenantId, filters);
    return {
      evidence: serializeRecurringSpendStatus(result, input.currency),
      evidenceKind: "recurring_spend",
    };
  }

  if (input.plan.intent === "cashflow_runway") {
    const result = await fetchCashflowRunway({
      tenantId: input.tenantId,
      tenantSlug: input.tenantSlug,
    });
    return {
      evidence: serializeCashflowRunway(result, input.currency),
      evidenceKind: "cashflow_runway",
    };
  }

  if (input.plan.intent === "savings_goals") {
    const result = await fetchSavingsGoalStatus(input.tenantId, filters);
    return {
      evidence: serializeSavingsGoalStatus(result, input.currency),
      evidenceKind: "savings_goals",
    };
  }

  if (input.plan.intent === "account_status") {
    const result = await fetchAccountStatus({
      tenantId: input.tenantId,
      filters,
    });
    return {
      evidence: serializeAccountStatus(result, input.currency),
      evidenceKind: "account_status",
    };
  }

  if (input.plan.intent === "investment_exposure") {
    const result = await fetchInvestmentExposure(input.tenantId);
    return {
      evidence: serializeInvestmentExposure(result, input.currency),
      evidenceKind: "investment_exposure",
    };
  }

  if (input.plan.intent === "savings_advice") {
    const result = await fetchSavingsAdvice(input.tenantId, input.tenantSlug, filters);
    return {
      evidence: serializeSavingsAdvice(result, input.currency),
      evidenceKind: "savings_advice",
    };
  }

  if (input.plan.intent === "cash_forecast") {
    return {
      evidence: await fetchCashForecast(input.tenantId, filters, input.currency),
      evidenceKind: "cash_forecast",
    };
  }

  if (input.plan.intent === "debt_payoff") {
    return {
      evidence: await fetchDebtPayoff(input.tenantId, filters, input.currency),
      evidenceKind: "debt_payoff",
    };
  }

  if (input.plan.intent === "money_checkup") {
    return {
      evidence: await fetchCheckup(input.tenantId, input.currency),
      evidenceKind: "money_checkup",
    };
  }

  return { evidence: undefined };
}

export async function createAssistantTurn(input: {
  tenantId: string;
  tenantSlug: string;
  history: AssistantChatMessage[];
  mode: AssistantMode;
  model?: AssistantModel;
  webSearch?: boolean;
}): Promise<AssistantTurnResult> {
  const factModel = getOllamaModelFact();
  const reasoningModel = getOllamaModelReasoning();
  const model = input.model ?? "local";
  const webSearch = model === "openai" && Boolean(input.webSearch);
  const lastUser = [...input.history].reverse().find((m) => m.role === "user");
  const priorEvidence = [...input.history]
    .reverse()
    .find((m) => m.role === "assistant" && m.evidence)?.evidence;

  if (!lastUser) {
    throw new Error("No user message");
  }

  // The facts don't depend on the plan, so load them while the model writes it.
  const contextReady = withSpan("assistant.context", {}, () =>
    buildFinancialContext({ tenantId: input.tenantId, tenantSlug: input.tenantSlug })
  );
  // Awaited below; this only stops an early failure from counting as unhandled.
  contextReady.catch(() => {});

  let evidence: string | undefined;
  let evidenceKind: string | undefined;
  let planRaw: string | undefined;
  let plan: AssistantPlan | undefined;

  try {
    const lastUserIndex = input.history.findIndex((message) => message === lastUser);
    const earlierMessages = input.history.slice(0, lastUserIndex).slice(-6);
    const planningContext = earlierMessages.length
      ? earlierMessages
          .map((message) => `${message.role.toUpperCase()}: ${message.content}`)
          .join("\n")
      : undefined;
    const planMessages: ChatMessage[] = [
      {
        role: "system",
        content:
          buildPlanPrompt(toISODate(appToday())) +
          (planningContext
            ? `\n\nCONVERSATION CONTEXT (use only to resolve references in the latest user message; the latest user message remains the request to plan):\n${planningContext}`
            : ""),
      },
      { role: "user", content: lastUser.content },
    ];
    planRaw = await timed("plan", model, () =>
      model === "openai"
        ? chatOpenAIJSON(planMessages)
        : chatJSON(planMessages, { model: factModel, schema: OLLAMA_PLAN_SCHEMA })
    );

    const parsed = planSchema.safeParse(JSON.parse(planRaw));
    if (parsed.success) {
      const chosen = parsed.data;
      plan = chosen;
      const { facts } = await contextReady;
      const fetched = await timed("evidence", model, () =>
        fetchEvidenceForPlan({
          tenantId: input.tenantId,
          tenantSlug: input.tenantSlug,
          currency: facts.currency,
          plan: chosen,
          priorEvidence,
        })
      );
      evidence = fetched.evidence;
      evidenceKind = fetched.evidenceKind;
      // Which filters, not their values: those can name merchants and amounts.
      logger.info(
        { intent: chosen.intent, filters: Object.keys(chosen.filters ?? {}), evidenceKind },
        "assistant evidence resolved"
      );
    } else {
      logger.warn(
        { issues: parsed.error.issues.map((issue) => issue.code) },
        "assistant plan validation failed"
      );
    }
  } catch (error) {
    logger.warn({ error: safeError(error) }, "assistant plan step failed");
  }

  const { block } = await contextReady;
  const systemPrompt =
    input.mode === "reasoning"
      ? buildReasoningNarrationPrompt(block, evidence, evidenceKind)
      : buildNarrationPrompt(block, evidence, evidenceKind);
  const messages: ChatMessage[] = [
    { role: "system", content: systemPrompt },
    ...input.history.map((m) => ({ role: m.role, content: m.content })),
  ];

  const stream =
    model === "openai"
      ? await streamOpenAIChat(messages, {
          reasoning: input.mode === "reasoning",
          webSearch,
        })
      : input.mode === "reasoning"
        ? await streamChatWithThinking(messages, { model: reasoningModel, temperature: 0.55 })
        : await streamChatText(messages, { model: factModel, temperature: 0.3 });

  return {
    stream,
    evidence,
    review: (answer) => ({
      ...whatsNext(evidenceKind),
      // Figures from the web are supposed to be new, so there's nothing to check.
      check: webSearch
        ? undefined
        : checkFigures(answer, [
            block,
            evidence ?? "",
            ...input.history.filter((m) => m.role === "user").map((m) => m.content),
          ]),
    }),
    diagnostics: {
      planRaw,
      plan,
      planValid: Boolean(plan),
      evidenceKind,
    },
  };
}

export async function collectAssistantStream(stream: ReadableStream<Uint8Array>): Promise<string> {
  const reader = stream.getReader();
  const decoder = new TextDecoder();
  let answer = "";

  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    answer += decoder.decode(value, { stream: true });
  }
  answer += decoder.decode();
  return answer;
}
