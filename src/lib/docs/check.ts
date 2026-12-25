// Which guides a change should have touched. Pure, so the pull request check
// (scripts/check-docs.ts) and its test share it.

type Guide = { slug: string; covers: string[] };

/** A line such as "Docs: not needed, only renames a variable". The reason is required. */
const SKIP_LINE = /^[ \t]*Docs:[ \t]*not needed\b[ \t]*[-—–:,.(]*[ \t]*[A-Za-z0-9].*$/im;

export function skipReason(prBody: string): string | null {
  // The template's example sits in an HTML comment and must not count.
  // Split rather than replace, so an unclosed or nested comment can't leave text behind.
  const [first, ...rest] = prBody.split("<!--");
  const visible = first + rest.map((part) => part.split("-->").slice(1).join("-->")).join("");
  return visible.match(SKIP_LINE)?.[0].trim() ?? null;
}

const isTest = (file: string) => /\.test\.tsx?$/.test(file);

const isUnder = (file: string, covered: string) =>
  covered.endsWith("/") ? file.startsWith(covered) : file === covered;

/** Guides whose code changed while the guide itself did not. */
export function staleGuides(guides: Guide[], changed: string[]) {
  return guides.flatMap(({ slug, covers }) => {
    if (changed.includes(`docs/guide/${slug}.md`)) return [];
    const files = changed.filter(
      (file) => !isTest(file) && covers.some((covered) => isUnder(file, covered))
    );
    return files.length ? [{ slug, files }] : [];
  });
}
