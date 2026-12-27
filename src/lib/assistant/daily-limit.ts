import { getAssistantDailyLimit } from "@/lib/env";
import { plural } from "@/lib/format";
import { countShared, uncount } from "@/lib/rate-limit";

const HOUR = 3_600_000;

type Question = { refused: string } | { giveBack: () => Promise<void> };

function wait(ms: number) {
  const hours = Math.round(ms / HOUR);
  return hours >= 1 ? plural(hours, "hour") : plural(Math.max(1, Math.ceil(ms / 60_000)), "minute");
}

/**
 * Counts one question that OpenAI will answer. The day starts with someone's first question,
 * so it doesn't matter where they live. `giveBack` is for a question that got no answer.
 * Without a working count there are no paid answers, which is why this may throw.
 */
export async function countQuestion(person: string, now = new Date()): Promise<Question> {
  const limit = getAssistantDailyLimit();
  if (limit === 0) return { refused: "Cloud answers are turned off here." };

  const key = `assistant:openai:${person}`;
  const { count, resetAt } = await countShared(key, 24 * HOUR, now);
  if (count > limit) {
    return {
      refused: `That's today's limit of ${plural(limit, "question")} for the Cloud model. You can ask again in about ${wait(resetAt - now.getTime())}.`,
    };
  }
  return { giveBack: () => uncount(key) };
}
