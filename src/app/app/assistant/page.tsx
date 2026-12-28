import type { Metadata } from "next";

import { AssistantView } from "@/components/features/assistant/assistant-view";
import { REASONING_STARTER_PROMPTS, STARTER_PROMPTS } from "@/lib/assistant/prompt";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Assistant" };

export default function AssistantPage() {
  return (
    <AssistantView
      starterPrompts={STARTER_PROMPTS}
      reasoningStarterPrompts={REASONING_STARTER_PROMPTS}
    />
  );
}
