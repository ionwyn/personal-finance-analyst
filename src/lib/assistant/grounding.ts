import type { FigureCheck } from "@/lib/assistant/stream-protocol";

// ─── Figure check ───────────────────────────────────────────────────────────
// The model is told to quote numbers, never work them out. This checks that it
// did: every amount and percentage in the answer is looked up in the data the
// model was given. It can't tell whether a real figure was used correctly, only
// that it wasn't made up.

const FIGURE_RE =
  /(?:\b(?:CAD|USD)\s?|(?:\b(?:C|US))?\$\s?)[-−]?\s?\d[\d,]*(?:\.\d+)?(?:\s?(?:k|m|thousand|million)\b)?|[-−]?\d[\d,]*(?:\.\d+)?\s?%/gi;
const NUMBER_RE = /\d[\d,]*(?:\.\d+)?/g;
const DATE_RE = /\b\d{4}-\d{2}(?:-\d{2})?\b/g;

type Figure = { text: string; value: number; tolerance: number };

function parseFigure(text: string): Figure | null {
  const digits = text.match(NUMBER_RE)?.[0].replace(/,/g, "");
  if (!digits) return null;
  const suffix = /(k|m|thousand|million)$/i.exec(text.trim())?.[1]?.toLowerCase();
  const scale = suffix ? (suffix.startsWith("m") ? 1_000_000 : 1000) : 1;
  const [whole, decimals = ""] = digits.split(".");
  const value = Number(digits) * scale;

  // How precisely was it written? "1,234.56" to the cent, "$1,200" to the
  // hundred, "$1.2k" to the hundred. Rounding that far is honest; more isn't.
  let tolerance = scale / 10 ** decimals.length / 2;
  if (!decimals && scale === 1) {
    const zeros = /0*$/.exec(whole)?.[0].length ?? 0;
    tolerance = zeros === 0 ? 1 : Math.min(10 ** zeros / 2, Math.max(1, value * 0.05));
  }
  return { text: text.trim(), value, tolerance: tolerance + 1e-9 };
}

function numbersIn(texts: string[]): number[] {
  return texts.flatMap((text) =>
    (text.replace(DATE_RE, " ").match(NUMBER_RE) ?? []).map((n) => Number(n.replace(/,/g, "")))
  );
}

export function checkFigures(answer: string, sources: string[]): FigureCheck {
  const known = numbersIn(sources);
  const seen = new Set<string>();
  const unmatched: string[] = [];
  let matched = 0;

  for (const text of answer.match(FIGURE_RE) ?? []) {
    const figure = parseFigure(text);
    if (!figure || seen.has(figure.text)) continue;
    seen.add(figure.text);
    const found =
      figure.value === 0 || known.some((n) => Math.abs(n - figure.value) <= figure.tolerance);
    if (found) matched += 1;
    else unmatched.push(figure.text);
  }
  return { matched, unmatched };
}
