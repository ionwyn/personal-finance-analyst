import { describe, expect, it } from "vitest";

import { ENOUGH, beatsPopular } from "@/lib/telemetry/contract/predictions";
import {
  suggestTool,
  TOOL_IDS,
  TOOL_INPUTS,
  TOOL_PATHS,
  TOOLS,
} from "@/lib/telemetry/contract/tools";

/** Counts only the constant, plus one page where given. */
const weights = (constant: number, page?: string, extra = 0) => [
  ...TOOL_INPUTS.map((path) => (path === page ? extra : 0)),
  constant,
];

describe("suggesting a tool", () => {
  it("never suggests something they already opened", () => {
    const opened = new Set(TOOL_PATHS.filter((path) => path !== TOOLS.calendar.path));
    expect(suggestTool({ opened })).toBe("calendar");
    expect(suggestTool({ opened, weights: { budgets: weights(9) } })).toBe("calendar");
    expect(suggestTool({ opened: new Set(TOOL_PATHS) })).toBeNull();
  });

  it("goes in order until there is something to go by", () => {
    expect(suggestTool({ opened: new Set() })).toBe(TOOL_IDS[0]);
    expect(suggestTool({ opened: new Set([TOOLS.budgets.path]) })).toBe("plan");
  });

  it("goes by what the person uses these days", () => {
    const model = {
      budgets: weights(1),
      markets: weights(0, "/app/portfolio", 2),
    };
    const opened = new Set(["/app", "/app/portfolio"]);
    expect(suggestTool({ opened, weights: model })).toBe("markets");
    expect(suggestTool({ opened, recent: new Set(["/app"]), weights: model })).toBe("budgets");
  });
});

describe("whether the model may be used", () => {
  const test = { people: ENOUGH.test, model: 60, popular: 45, onlyModel: 20, onlyPopular: 5 };

  it("takes more than a lucky lead", () => {
    expect(beatsPopular(test)).toBe(true);
    expect(beatsPopular({ ...test, onlyModel: 9 })).toBe(false);
    expect(beatsPopular({ ...test, onlyModel: 5, onlyPopular: 20 })).toBe(false);
    expect(beatsPopular({ ...test, onlyModel: 0, onlyPopular: 0 })).toBe(false);
  });

  it("takes enough people", () => {
    expect(beatsPopular({ ...test, people: ENOUGH.test - 1 })).toBe(false);
    expect(beatsPopular({ ...test, onlyPopular: null })).toBe(false);
    expect(beatsPopular(null)).toBe(false);
  });
});
