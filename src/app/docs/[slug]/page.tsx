import { notFound } from "next/navigation";

import { DocArticle } from "@/components/features/docs/doc-article";
import { getDocs } from "@/lib/docs/content";

type Props = { params: Promise<{ slug: string }> };

export async function generateMetadata({ params }: Props) {
  const { slug } = await params;
  const page = getDocs().find((doc) => doc.slug === slug);
  return page ? { title: page.title, description: page.summary } : {};
}

export default async function DocPageRoute({ params }: Props) {
  const { slug } = await params;
  const docs = getDocs();
  const index = docs.findIndex((doc) => doc.slug === slug);
  if (index === -1) notFound();

  return (
    <DocArticle page={docs[index]} all={docs} previous={docs[index - 1]} next={docs[index + 1]} />
  );
}
