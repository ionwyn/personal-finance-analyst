import { DocsIndex } from "@/components/features/docs/docs-index";
import { PageHeader } from "@/components/ui";
import { CATEGORIES, getDocs } from "@/lib/docs/content";

export default function DocsHome() {
  const pages = getDocs().map(({ slug, title, category, summary, body }) => ({
    slug,
    title,
    category,
    summary,
    text: body.toLowerCase(),
  }));

  return (
    <>
      <PageHeader
        title="Docs"
        subtitle="What each page does, how to use it and where its numbers come from"
      />
      <DocsIndex pages={pages} categories={[...CATEGORIES]} />
    </>
  );
}
