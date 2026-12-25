"use client";

import Link from "next/link";
import { useState } from "react";

import { Input } from "@/components/ui";
import styles from "./docs.module.scss";

type Entry = { slug: string; title: string; category: string; summary: string; text: string };

export function DocsIndex({ pages, categories }: { pages: Entry[]; categories: string[] }) {
  const [query, setQuery] = useState("");
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const found = pages.filter((page) => {
    const all = `${page.title} ${page.summary} ${page.category} ${page.text}`.toLowerCase();
    return words.every((word) => all.includes(word));
  });

  return (
    <div className={styles.index}>
      <Input
        type="search"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        placeholder="Search the docs, e.g. “safe to sweep”"
        aria-label="Search the docs"
      />
      {found.length === 0 ? <p className={styles.empty}>No pages mention “{query}”.</p> : null}
      {categories.map((category) => {
        const inCategory = found.filter((page) => page.category === category);
        if (!inCategory.length) return null;
        return (
          <section key={category}>
            <h2 className={styles.category}>{category}</h2>
            <div className={styles.cards}>
              {inCategory.map((page) => (
                <Link key={page.slug} href={`/docs/${page.slug}` as never} className={styles.card}>
                  <strong>{page.title}</strong>
                  <span>{page.summary}</span>
                </Link>
              ))}
            </div>
          </section>
        );
      })}
    </div>
  );
}
