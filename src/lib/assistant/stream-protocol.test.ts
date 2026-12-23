import { describe, expect, it } from "vitest";

import {
  AssistantStreamParser,
  encodeFrame,
  EVIDENCE_SEP,
  TRAILER_SEP,
} from "@/lib/assistant/stream-protocol";

const trailer = { check: { matched: 2, unmatched: [] }, followUps: ["Why — à propos?"] };
const parse = (mode: "fact" | "reasoning", stream: string, size: number) => {
  const parser = new AssistantStreamParser(mode);
  for (let i = 0; i < stream.length; i += size) parser.push(stream.slice(i, i + size));
  const { content, thinking, evidence, trailer: end } = parser;
  return { content, thinking, evidence, trailer: end };
};

describe("assistant stream", () => {
  const fact =
    encodeFrame(EVIDENCE_SEP, { evidence: "ROWS\n- Café" }) +
    "Line one\nLine two" +
    encodeFrame(TRAILER_SEP, trailer);
  const reasoning =
    "\x02Let me see\x02 more\x03The answer\x03 is 5" + encodeFrame(TRAILER_SEP, trailer);

  it.each([1, 3, 7, 10_000])("reads the same however it is split (%i chars)", (size) => {
    expect(parse("fact", fact, size)).toEqual({
      content: "Line one\nLine two",
      thinking: "",
      evidence: "ROWS\n- Café",
      trailer,
    });
    expect(parse("reasoning", reasoning, size)).toMatchObject({
      content: "The answer is 5",
      thinking: "Let me see more",
      trailer,
    });
  });

  it("survives a stream cut off in the middle of a frame", () => {
    const cut = parse("fact", fact.slice(0, -10), 5);
    expect(cut.content).toBe("Line one\nLine two");
    expect(cut.trailer).toBeUndefined();
  });
});
