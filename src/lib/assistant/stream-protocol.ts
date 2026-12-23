// ─── Assistant stream format ────────────────────────────────────────────────
// One text stream carries four things, told apart by control characters that
// never occur in prose:
//   \x04 <base64 json> \n   first, if there is evidence
//   \x02 thinking…  \x03 answer…   alternating, in reasoning mode
//   \x05 <base64 json> \n   last: how the answer checked out, and what's next
// Used by both the server route and the chat view.

export const THINK_SEP = "\x02";
export const ANSWER_SEP = "\x03";
export const EVIDENCE_SEP = "\x04";
export const TRAILER_SEP = "\x05";

export type FigureCheck = {
  /** Figures in the answer that appear in the data it was given. */
  matched: number;
  /** Figures that don't, as written. */
  unmatched: string[];
};

export type AnswerTrailer = {
  check?: FigureCheck;
  followUps: string[];
  source?: { label: string; href: string };
};

export function encodeFrame(separator: string, payload: unknown): string {
  const bytes = new TextEncoder().encode(JSON.stringify(payload));
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return `${separator}${btoa(binary)}\n`;
}

function decodeFrame<T>(encoded: string): T | undefined {
  try {
    const bytes = Uint8Array.from(atob(encoded), (char) => char.charCodeAt(0));
    return JSON.parse(new TextDecoder().decode(bytes)) as T;
  } catch {
    return undefined;
  }
}

/** Feed it chunks as they arrive, split anywhere; read the fields at any time. */
export class AssistantStreamParser {
  content = "";
  thinking = "";
  evidence: string | undefined;
  trailer: AnswerTrailer | undefined;

  private channel: "thinking" | "answer";
  /** The separator and payload so far of a frame whose newline hasn't arrived. */
  private frame: string | null = null;

  constructor(mode: "fact" | "reasoning") {
    // Reasoning models think first, so unmarked text belongs to the thinking.
    this.channel = mode === "reasoning" ? "thinking" : "answer";
  }

  push(chunk: string) {
    let rest = chunk;
    while (rest.length > 0) {
      if (this.frame !== null) {
        const end = rest.indexOf("\n");
        this.frame += end === -1 ? rest : rest.slice(0, end);
        if (end === -1) return;
        this.finishFrame();
        rest = rest.slice(end + 1);
        continue;
      }
      const at = rest.search(/[\x02-\x05]/);
      this.append(at === -1 ? rest : rest.slice(0, at));
      if (at === -1) return;
      const separator = rest[at];
      if (separator === THINK_SEP) this.channel = "thinking";
      else if (separator === ANSWER_SEP) this.channel = "answer";
      else this.frame = separator;
      rest = rest.slice(at + 1);
    }
  }

  private append(text: string) {
    if (this.channel === "thinking") this.thinking += text;
    else this.content += text;
  }

  private finishFrame() {
    const frame = this.frame ?? "";
    this.frame = null;
    if (frame[0] === EVIDENCE_SEP) {
      this.evidence = decodeFrame<{ evidence?: string }>(frame.slice(1))?.evidence;
    } else {
      this.trailer = decodeFrame<AnswerTrailer>(frame.slice(1));
    }
  }
}
