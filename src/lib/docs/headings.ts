/** The anchor id of a heading, shared by the page and its "On this page" list. */
export function headingId(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, "")
    .trim()
    .replace(/\s+/g, "-");
}

/** The second-level headings of a Markdown page, ignoring code blocks. */
export function pageSections(markdown: string): { id: string; text: string }[] {
  const prose = markdown.replace(/```[\s\S]*?```/g, "");
  return [...prose.matchAll(/^## (.+)$/gm)].map(([, raw]) => {
    const text = raw.replace(/[`*_]/g, "").trim();
    return { id: headingId(text), text };
  });
}
