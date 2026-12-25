import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";

/**
 * The user guide. Each page is a Markdown file in docs/guide/ with a small header
 * naming its category and the code it describes. `docs.test.ts` and
 * scripts/check-docs.ts use that header to keep pages in step with the app.
 */
export const DOCS_DIR = path.join(process.cwd(), "docs", "guide");

/** Categories in the order readers meet them. */
export const CATEGORIES = [
  "Start here",
  "Everyday money",
  "Planning ahead",
  "Investing",
  "Your data",
] as const;

export type Category = (typeof CATEGORIES)[number];

export type DocPage = {
  slug: string;
  title: string;
  category: Category;
  order: number;
  summary: string;
  /** App pages this guide explains, e.g. "/app/budgets". */
  routes: string[];
  /** Files and folders this guide describes. A change there should update it. */
  covers: string[];
  body: string;
};

export function parseDoc(slug: string, source: string): DocPage {
  const match = /^---\n([\s\S]*?)\n---\n([\s\S]*)$/.exec(source);
  if (!match) throw new Error(`docs/guide/${slug}.md has no header block`);

  const fields: Record<string, string> = {};
  for (const line of match[1].split("\n")) {
    const colon = line.indexOf(":");
    if (colon > 0) fields[line.slice(0, colon).trim()] = line.slice(colon + 1).trim();
  }
  const list = (value = "") =>
    value
      .split(",")
      .map((item) => item.trim())
      .filter(Boolean);

  const category = CATEGORIES.find((c) => c === fields.category);
  if (!fields.title || !fields.summary || !category) {
    throw new Error(`docs/guide/${slug}.md needs a title, a summary and a known category`);
  }

  return {
    slug,
    title: fields.title,
    category,
    order: Number(fields.order ?? 100),
    summary: fields.summary,
    routes: list(fields.routes),
    covers: list(fields.covers),
    body: match[2].trim(),
  };
}

let cached: DocPage[] | null = null;

/** All pages, in reading order. */
export function getDocs(): DocPage[] {
  if (cached && process.env.NODE_ENV === "production") return cached;
  cached = readdirSync(DOCS_DIR)
    .filter((file) => file.endsWith(".md"))
    .map((file) => parseDoc(file.slice(0, -3), readFileSync(path.join(DOCS_DIR, file), "utf8")))
    .sort(
      (a, b) =>
        CATEGORIES.indexOf(a.category) - CATEGORIES.indexOf(b.category) ||
        a.order - b.order ||
        a.title.localeCompare(b.title)
    );
  return cached;
}
