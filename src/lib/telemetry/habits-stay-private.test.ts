import { ESLint } from "eslint";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { flush, setTrackingEnabled, track } from "@/lib/telemetry/client";

// The habits page promises that nobody else sees what's on it. These are the two things
// that keep that promise when someone changes the code later.

describe("the lint rules between habits and usage tracking", () => {
  const eslint = new ESLint();
  const problems = async (filePath: string, code: string) => {
    const [result] = await eslint.lintText(code, { filePath });
    return result.messages
      .map(({ ruleId }) => ruleId)
      .filter((rule) => rule?.startsWith("no-restricted"));
  };

  it("stop either from reaching the other", { timeout: 60_000 }, async () => {
    const readsHabits = 'import { getHabits } from "@/lib/habits/store";\nvoid getHabits;\n';
    const readsTable = "export const all = (prisma: any) => prisma.habitEvent.findMany();\n";
    const tracks = 'import { track } from "@/lib/telemetry/client";\nvoid track;\n';

    for (const file of [
      "src/lib/telemetry/usage.ts",
      "src/lib/behaviour/ask.ts",
      "src/lib/assistant/context.ts",
      "src/app/admin/page.tsx",
      "services/telemetry/src/gateway/main.ts",
    ]) {
      expect(await problems(file, readsHabits), file).toEqual(["no-restricted-imports"]);
      expect(await problems(file, readsTable), file).toEqual(["no-restricted-syntax"]);
    }
    for (const file of [
      "src/lib/habits/store.ts",
      "src/components/features/habits/habits-view.tsx",
      "src/app/app/habits/page.tsx",
      "src/app/api/habits/route.ts",
    ]) {
      expect(await problems(file, tracks), file).toEqual(["no-restricted-imports"]);
      expect(await problems(file, readsHabits + readsTable), file).toEqual([]);
    }
  });
});

describe("usage tracking on the habits page", () => {
  const send = vi.fn<(url: string, init: { body: string }) => Promise<{ status: number }>>();
  beforeEach(() => {
    vi.stubGlobal("window", { innerWidth: 1200, matchMedia: () => ({ matches: false }) });
    vi.stubGlobal("fetch", send.mockResolvedValue({ status: 200 }));
  });

  it("records nothing there", () => {
    setTrackingEnabled(true);
    track("page_view", {}, "/app/habits");
    track("page_left", { seconds: 4, scroll: 0 }, "/app/habits/");
    track("page_view", {}, "/app/plan");
    flush();
    const { events } = JSON.parse(send.mock.calls[0][1].body);
    expect(events.map(({ path }: { path: string }) => path)).toEqual(["/app/plan"]);
    setTrackingEnabled(false);
  });
});
