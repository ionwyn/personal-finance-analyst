"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowUpRight,
  Check,
  ChevronRight,
  Copy,
  CircleCheck,
  RotateCw,
  Send,
  Sparkles,
  ThumbsDown,
  ThumbsUp,
  TriangleAlert,
} from "lucide-react";
import type { Route } from "next";
import Link from "next/link";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import clsx from "clsx";
import type { ElementContent, Root, RootContent } from "hast";

import { PageHeader, SegmentedControl } from "@/components/ui";
import {
  type AnswerTrailer,
  AssistantStreamParser,
  type FigureCheck,
} from "@/lib/assistant/stream-protocol";
import { track } from "@/lib/telemetry/client";

import styles from "./assistant-view.module.scss";

type ChatRole = "user" | "assistant";
type AssistantMode = "fact" | "reasoning";
type AssistantModel = "local" | "openai";
type WebSearchMode = "off" | "on";
type Feedback = "up" | "down";
type Msg = {
  role: ChatRole;
  content: string;
  thinking?: string;
  evidence?: string;
  trailer?: AnswerTrailer;
  feedback?: Feedback;
};

const OPENAI_MODEL_LABEL = "Cloud";

function formatElapsed(seconds: number): string {
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return `${m}:${s.toString().padStart(2, "0")}`;
}

// Money like "CAD 1,234.56", "CAD -1,234.56", "$1,234", "-$50", "C$1,000.00".
const CURRENCY_RE =
  /\b(?:CAD|USD)\s-?\d[\d,]*(?:\.\d{1,2})?|-?(?:C\$|US\$|\$)\s?\d[\d,]*(?:\.\d{1,2})?/g;

// Split a text node, wrapping each currency amount in a span we can style. A
// global class (not CSS-module-hashed) is used so a plain string className
// survives react-markdown; it's targeted via :global() in the stylesheet.
function splitCurrencyText(value: string): ElementContent[] {
  const re = new RegExp(CURRENCY_RE.source, "g");
  const out: ElementContent[] = [];
  let last = 0;
  let match: RegExpExecArray | null;
  while ((match = re.exec(value)) !== null) {
    if (match.index > last) out.push({ type: "text", value: value.slice(last, match.index) });
    out.push({
      type: "element",
      tagName: "span",
      properties: { className: ["assistant-currency"] },
      children: [{ type: "text", value: match[0] }],
    });
    last = match.index + match[0].length;
  }
  if (last < value.length) out.push({ type: "text", value: value.slice(last) });
  return out;
}

function expandCurrency<T extends RootContent>(children: T[]): T[] {
  const next: T[] = [];
  for (const child of children) {
    if (child.type === "text") {
      next.push(...(splitCurrencyText(child.value) as T[]));
    } else {
      // Leave code/pre untouched so amounts stay literal inside code spans.
      if (child.type === "element" && child.tagName !== "code" && child.tagName !== "pre") {
        child.children = expandCurrency(child.children);
      }
      next.push(child);
    }
  }
  return next;
}

/** rehype plugin: highlight currency amounts in the rendered answer. */
function rehypeHighlightCurrency() {
  return (tree: Root) => {
    tree.children = expandCurrency(tree.children);
  };
}

/**
 * Render an assistant answer as Markdown. The model is prompted to use Markdown
 * (bold, bullets, GitHub-flavoured tables) for structured replies; `remark-gfm`
 * adds table/strikethrough/autolink support on top of CommonMark. Raw HTML is not
 * enabled, so model output can't inject markup. A rehype pass then highlights
 * currency amounts so the figures stand out from the prose.
 *
 * While `streaming`, only blocks that have closed (everything up to the last
 * blank line) are parsed as Markdown; the in-progress trailing block is shown as
 * plain text. This stops a half-built table or list from re-parsing and
 * reflowing on every token. The closed portion is memoised so it isn't re-parsed
 * until another block actually completes.
 */
function AssistantMarkdown({
  children,
  streaming = false,
}: {
  children: string;
  streaming?: boolean;
}) {
  const splitAt = streaming ? children.lastIndexOf("\n\n") : -1;
  const settled = streaming ? (splitAt === -1 ? "" : children.slice(0, splitAt)) : children;
  const tail = streaming ? (splitAt === -1 ? children : children.slice(splitAt + 2)) : "";

  const rendered = useMemo(
    () =>
      settled ? (
        <ReactMarkdown remarkPlugins={[remarkGfm]} rehypePlugins={[rehypeHighlightCurrency]}>
          {settled}
        </ReactMarkdown>
      ) : null,
    [settled]
  );

  return (
    <div className={styles.markdown}>
      {rendered}
      {tail ? <div className={styles.streamTail}>{tail}</div> : null}
    </div>
  );
}

/** Three staggered pulsing dots shown while the model's answer is still empty. */
function TypingDots() {
  return (
    <span className={styles.dots} role="status" aria-label="Assistant is typing">
      <span className={styles.dot} />
      <span className={styles.dot} />
      <span className={styles.dot} />
    </span>
  );
}

/**
 * Collapsible chain-of-thought. While `live` (the model is still reasoning), it
 * auto-expands and streams so the long wait is visible; once the answer starts
 * it collapses back to a toggle.
 */
function ThinkingBlock({
  text,
  live = false,
  elapsed,
}: {
  text: string;
  live?: boolean;
  elapsed?: number;
}) {
  const [open, setOpen] = useState(false);
  const show = open || live;
  const bodyRef = useRef<HTMLDivElement>(null);

  // Keep the streaming reasoning scrolled to the latest line while live.
  useEffect(() => {
    if (live && bodyRef.current) {
      bodyRef.current.scrollTop = bodyRef.current.scrollHeight;
    }
  }, [text, live]);

  return (
    <div className={styles.thinking}>
      <button type="button" className={styles.thinkingToggle} onClick={() => setOpen((o) => !o)}>
        <ChevronRight size={12} className={show ? styles.thinkingChevronOpen : undefined} />
        <span className={live ? styles.thinkingLive : undefined}>
          Reasoning
          {live && elapsed != null ? ` · ${formatElapsed(elapsed)}` : ""}
        </span>
      </button>
      {show ? (
        <div ref={bodyRef} className={live ? styles.thinkingBodyLive : styles.thinkingBody}>
          {text}
        </div>
      ) : null}
    </div>
  );
}

/**
 * Collapsible "evidence" panel showing the server-computed rows and figures the
 * answer was grounded in — the same block the model was given. It lets the user
 * audit exactly what a reply was based on, and only appears when the turn
 * actually fetched evidence (row-level, aggregate, or status questions; plain
 * summary answers carry none).
 */
function EvidenceBlock({ text }: { text: string }) {
  const [open, setOpen] = useState(false);
  return (
    <div className={styles.evidence}>
      <button type="button" className={styles.evidenceToggle} onClick={() => setOpen((o) => !o)}>
        <ChevronRight size={12} className={open ? styles.thinkingChevronOpen : undefined} />
        <span>Evidence</span>
      </button>
      {open ? <div className={styles.evidenceBody}>{text}</div> : null}
    </div>
  );
}

/**
 * Whether the figures in the answer appear in the data it was given. A model can
 * still use a real number wrongly, so this says what was checked and no more.
 */
function FigureCheckNote({ check }: { check: FigureCheck }) {
  const { matched, unmatched } = check;
  if (unmatched.length > 0) {
    const listed = unmatched.slice(0, 4).join(", ");
    const more = unmatched.length > 4 ? ` and ${unmatched.length - 4} more` : "";
    return (
      <div className={styles.check} data-ok="false">
        <TriangleAlert size={13} aria-hidden="true" />
        <span>
          Not found in your data: {listed}
          {more}. The AI may have worked {unmatched.length === 1 ? "it" : "them"} out itself, so
          double-check before relying on {unmatched.length === 1 ? "it" : "them"}.
        </span>
      </div>
    );
  }
  if (matched === 0) return null;
  return (
    <div className={styles.check} data-ok="true">
      <CircleCheck size={13} aria-hidden="true" />
      <span>
        {matched === 1 ? "The figure here comes" : `All ${matched} figures here come`} from your
        data.
      </span>
    </div>
  );
}

/** Where the answer came from and what to ask next, under the latest reply. */
function WhatsNext({
  trailer,
  onAsk,
}: {
  trailer: AnswerTrailer;
  onAsk: (question: string) => void;
}) {
  return (
    <div className={styles.next}>
      {trailer.followUps.map((question) => (
        <button
          key={question}
          type="button"
          className={styles.starter}
          onClick={() => onAsk(question)}
        >
          {question}
        </button>
      ))}
      {trailer.source ? (
        <Link href={trailer.source.href as Route} className={styles.sourceLink}>
          Open {trailer.source.label}
          <ArrowUpRight size={12} aria-hidden="true" />
        </Link>
      ) : null}
    </div>
  );
}

/**
 * Copy / regenerate / feedback controls shown beneath a finished answer.
 * Regenerate is offered only on the latest turn. Feedback is stored on the
 * message (client-side only for now) so the thumb selection is reflected.
 */
function MessageActions({
  content,
  canRegenerate,
  feedback,
  onRegenerate,
  onFeedback,
}: {
  content: string;
  canRegenerate: boolean;
  feedback?: Feedback;
  onRegenerate: () => void;
  onFeedback: (value: Feedback) => void;
}) {
  const [copied, setCopied] = useState(false);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(content);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      // Clipboard may be unavailable (e.g. insecure context); fail quietly.
    }
  };

  return (
    <div className={styles.actions}>
      <button
        type="button"
        className={styles.actionBtn}
        onClick={copy}
        aria-label={copied ? "Copied" : "Copy answer"}
        title={copied ? "Copied" : "Copy"}
      >
        {copied ? <Check size={13} /> : <Copy size={13} />}
      </button>
      {canRegenerate ? (
        <button
          type="button"
          className={styles.actionBtn}
          onClick={onRegenerate}
          aria-label="Regenerate answer"
          title="Regenerate"
        >
          <RotateCw size={13} />
        </button>
      ) : null}
      <button
        type="button"
        className={clsx(styles.actionBtn, feedback === "up" && styles.actionBtnActive)}
        onClick={() => onFeedback("up")}
        aria-label="Good answer"
        aria-pressed={feedback === "up"}
        title="Good answer"
      >
        <ThumbsUp size={13} />
      </button>
      <button
        type="button"
        className={clsx(styles.actionBtn, feedback === "down" && styles.actionBtnActive)}
        onClick={() => onFeedback("down")}
        aria-label="Bad answer"
        aria-pressed={feedback === "down"}
        title="Bad answer"
      >
        <ThumbsDown size={13} />
      </button>
    </div>
  );
}

/**
 * Starters arrive as props rather than an import: they live in the same config
 * file as the system prompts, which would otherwise ship to the browser too.
 */
export function AssistantView({
  starterPrompts,
  reasoningStarterPrompts,
}: {
  starterPrompts: string[];
  reasoningStarterPrompts: string[];
}) {
  const [messages, setMessages] = useState<Msg[]>([]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [mode, setMode] = useState<AssistantMode>("fact");
  const [model, setModel] = useState<AssistantModel>("local");
  const [webSearch, setWebSearch] = useState<WebSearchMode>("off");
  const [elapsed, setElapsed] = useState(0);
  const scrollRef = useRef<HTMLDivElement>(null);

  // Tick a seconds counter while a request is in flight. Reasoning answers can
  // take minutes on CPU, so a running clock signals the model is still working.
  // (elapsed is reset to 0 in send() before busy flips on.)
  useEffect(() => {
    if (!busy) return;
    const start = Date.now();
    const id = setInterval(() => setElapsed(Math.floor((Date.now() - start) / 1000)), 1000);
    return () => clearInterval(id);
  }, [busy]);

  const scrollToEnd = () => {
    requestAnimationFrame(() => {
      scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: "smooth" });
    });
  };

  // Stream an assistant reply for `history` (which must end with a user turn).
  // Shared by send() and regenerate().
  async function streamAssistant(history: Msg[]) {
    setError(null);
    setElapsed(0);
    setBusy(true);
    scrollToEnd();

    // Placeholder assistant message we stream tokens into.
    setMessages((m) => [...m, { role: "assistant", content: "" }]);

    try {
      // Send only role+content, dropping any empty turns (e.g. a prior
      // thinking-only reply) the server's schema would reject.
      const payload = history
        .filter((m) => m.content.trim().length > 0)
        .map((m) => ({
          role: m.role,
          content: m.content,
          ...(m.evidence ? { evidence: m.evidence } : {}),
        }));
      const res = await fetch("/api/assistant/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          messages: payload,
          mode,
          model,
          webSearch: model === "openai" && webSearch === "on",
        }),
      });

      if (!res.ok || !res.body) {
        const data = (await res.json().catch(() => null)) as { error?: string } | null;
        throw new Error(data?.error ?? "Something went wrong talking to the model.");
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      const parser = new AssistantStreamParser(mode);
      const showProgress = () => {
        const { content, thinking, evidence, trailer } = parser;
        setMessages((m) => [
          ...m.slice(0, -1),
          { role: "assistant", content, thinking: thinking || undefined, evidence, trailer },
        ]);
        scrollToEnd();
      };
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        parser.push(decoder.decode(value, { stream: true }));
        showProgress();
      }
      if (!parser.content) {
        // No answer text arrived. Substitute a fallback so the message never
        // carries empty content into history (which the server rejects on the
        // next turn). Keep any thinking so the user can still see what happened.
        setMessages((m) => {
          const copy = [...m];
          copy[copy.length - 1] = {
            role: "assistant",
            content: parser.thinking
              ? "(The model produced only reasoning, no answer. Try again, or switch to Fact mode.)"
              : model === "openai"
                ? "(No response. Is the OpenAI model configured?)"
                : "(No response. Is the local model running?)",
            thinking: parser.thinking || undefined,
            evidence: parser.evidence,
          };
          return copy;
        });
      }
    } catch (e) {
      setMessages((m) => m.slice(0, -1)); // drop the empty assistant placeholder
      setError(e instanceof Error ? e.message : "Request failed.");
    } finally {
      setBusy(false);
      scrollToEnd();
    }
  }

  async function send(text: string) {
    const trimmed = text.trim();
    if (!trimmed || busy) return;
    const history: Msg[] = [...messages, { role: "user", content: trimmed }];
    setMessages(history);
    setInput("");
    track("assistant_asked", { mode, model });
    await streamAssistant(history);
  }

  // Re-run the latest turn: drop the trailing assistant reply and stream a fresh
  // one from the same user message.
  function regenerate() {
    if (busy) return;
    let cut = messages.length;
    while (cut > 0 && messages[cut - 1].role === "assistant") cut--;
    const history = messages.slice(0, cut);
    if (history.length === 0 || history[history.length - 1].role !== "user") return;
    setMessages(history);
    void streamAssistant(history);
  }

  // Toggle a thumbs rating. Only the rating and which model answered are kept,
  // never the question or the answer (see lib/telemetry/contract/events.ts).
  function recordFeedback(index: number, value: Feedback) {
    if (messages[index]?.feedback !== value) {
      track("assistant_rated", { rating: value, mode, model });
    }
    setMessages((m) =>
      m.map((msg, i) =>
        i === index ? { ...msg, feedback: msg.feedback === value ? undefined : value } : msg
      )
    );
  }

  const empty = messages.length === 0;
  const starters = mode === "reasoning" ? reasoningStarterPrompts : starterPrompts;
  const subtitle =
    model === "openai"
      ? "Ask about your money. OpenAI mode sends redacted context and selected evidence to the API."
      : "Ask about your money. Local models answer from your own data on this machine.";

  return (
    <div className={styles.wrap}>
      <PageHeader title="Assistant" subtitle={subtitle} />

      <div className={styles.modeBar}>
        <div className={styles.modeGroup}>
          <SegmentedControl<AssistantMode>
            label="Assistant mode"
            value={mode}
            options={[
              { value: "fact", label: "Fact" },
              { value: "reasoning", label: "Reasoning" },
            ]}
            onChange={setMode}
          />
          <SegmentedControl<AssistantModel>
            label="Assistant model"
            value={model}
            options={[
              { value: "local", label: "Local" },
              { value: "openai", label: OPENAI_MODEL_LABEL },
            ]}
            onChange={(value) => {
              setModel(value);
              if (value === "local") setWebSearch("off");
            }}
          />
          {model === "openai" ? (
            <SegmentedControl<WebSearchMode>
              label="OpenAI web search"
              value={webSearch}
              options={[
                { value: "off", label: "No web" },
                { value: "on", label: "Web" },
              ]}
              onChange={setWebSearch}
            />
          ) : null}
        </div>
      </div>

      <div className={styles.chat}>
        <div className={styles.messages} ref={scrollRef}>
          {empty ? (
            <div className={styles.welcome}>
              <Sparkles size={20} />
              <p>Ask a question about your finances to get started.</p>
              <div className={styles.starters}>
                {starters.map((p) => (
                  <button key={p} type="button" className={styles.starter} onClick={() => send(p)}>
                    {p}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            messages.map((m, i) => {
              const isActive = busy && i === messages.length - 1;
              // The model is mid-reasoning: thinking is streaming, answer hasn't
              // started. Show the live reasoning panel and hide the empty bubble.
              const liveThinking = isActive && !m.content && Boolean(m.thinking);
              return (
                <div key={i} className={m.role === "user" ? styles.userMsg : styles.assistantMsg}>
                  {m.role === "assistant" && m.thinking ? (
                    <ThinkingBlock
                      text={m.thinking}
                      live={liveThinking}
                      elapsed={liveThinking ? elapsed : undefined}
                    />
                  ) : null}
                  {m.content || !liveThinking ? (
                    <div className={styles.bubble}>
                      {m.content ? (
                        m.role === "assistant" ? (
                          <AssistantMarkdown streaming={isActive}>{m.content}</AssistantMarkdown>
                        ) : (
                          m.content
                        )
                      ) : isActive ? (
                        mode === "reasoning" ? (
                          <span className={styles.loading}>
                            Reasoning {formatElapsed(elapsed)} <TypingDots />
                          </span>
                        ) : (
                          <TypingDots />
                        )
                      ) : (
                        ""
                      )}
                    </div>
                  ) : null}
                  {m.trailer?.check && !isActive ? (
                    <FigureCheckNote check={m.trailer.check} />
                  ) : null}
                  {m.role === "assistant" && m.evidence && m.content ? (
                    <EvidenceBlock text={m.evidence} />
                  ) : null}
                  {m.role === "assistant" && m.content && !isActive ? (
                    <MessageActions
                      content={m.content}
                      canRegenerate={i === messages.length - 1 && !busy}
                      feedback={m.feedback}
                      onRegenerate={regenerate}
                      onFeedback={(value) => recordFeedback(i, value)}
                    />
                  ) : null}
                  {m.trailer && i === messages.length - 1 && !busy ? (
                    <WhatsNext trailer={m.trailer} onAsk={(question) => void send(question)} />
                  ) : null}
                </div>
              );
            })
          )}
        </div>

        {error ? <div className={styles.error}>{error}</div> : null}

        <form
          className={styles.composer}
          onSubmit={(e) => {
            e.preventDefault();
            send(input);
          }}
        >
          <input
            className={styles.field}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="Ask about your spending, income, or investments…"
            disabled={busy}
            aria-label="Message"
          />
          <button
            className={styles.sendBtn}
            type="submit"
            disabled={busy || !input.trim()}
            aria-label="Send"
          >
            <Send size={15} />
          </button>
        </form>
      </div>
    </div>
  );
}
