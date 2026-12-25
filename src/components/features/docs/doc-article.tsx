import Link from "next/link";
import { isValidElement, type ReactNode } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";

import { CATEGORIES, type DocPage } from "@/lib/docs/content";
import { headingId, pageSections } from "@/lib/docs/headings";
import styles from "./docs.module.scss";

function textOf(node: ReactNode): string {
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(textOf).join("");
  return isValidElement<{ children?: ReactNode }>(node) ? textOf(node.props.children) : "";
}

export function DocArticle({
  page,
  all,
  previous,
  next,
}: {
  page: DocPage;
  all: DocPage[];
  previous?: DocPage;
  next?: DocPage;
}) {
  const sections = pageSections(page.body);
  const appPage = page.routes.find((route) => !route.includes("["));

  const menu = (
    <nav aria-label="Docs pages">
      <Link href={"/docs" as never} className={styles.menuHome}>
        All docs
      </Link>
      {CATEGORIES.map((category) => (
        <div key={category}>
          <div className={styles.menuCategory}>{category}</div>
          {all
            .filter((doc) => doc.category === category)
            .map((doc) => (
              <Link
                key={doc.slug}
                href={`/docs/${doc.slug}` as never}
                className={doc.slug === page.slug ? styles.menuActive : styles.menuLink}
                aria-current={doc.slug === page.slug ? "page" : undefined}
              >
                {doc.title}
              </Link>
            ))}
        </div>
      ))}
    </nav>
  );

  return (
    <div className={styles.layout}>
      <aside className={styles.menu}>{menu}</aside>
      <details className={styles.phoneMenu}>
        <summary>All pages</summary>
        {menu}
      </details>

      <article className={styles.article}>
        <p className={styles.crumb}>{page.category}</p>
        <h1>{page.title}</h1>
        <p className={styles.summary}>{page.summary}</p>
        {appPage ? (
          <p>
            <Link href={appPage as never} className={styles.open}>
              Open this page in the app →
            </Link>
          </p>
        ) : null}

        <ReactMarkdown
          remarkPlugins={[remarkGfm]}
          components={{
            h2: ({ children }) => <h2 id={headingId(textOf(children))}>{children}</h2>,
            a: ({ href = "", children }) =>
              href.startsWith("http") ? (
                <a href={encodeURI(href)} target="_blank" rel="noreferrer">
                  {children}
                </a>
              ) : (
                // Links between pages are written as "budgets"; app links start with "/".
                <Link href={encodeURI(/^[/#]/.test(href) ? href : `/docs/${href}`) as never}>
                  {children}
                </Link>
              ),
            table: ({ children }) => (
              <div className={styles.tableScroll}>
                <table>{children}</table>
              </div>
            ),
            img: ({ src, alt }) => (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={encodeURI(String(src))} alt={alt ?? ""} loading="lazy" />
            ),
          }}
        >
          {page.body}
        </ReactMarkdown>

        <footer className={styles.pager}>
          {previous ? (
            <Link href={`/docs/${previous.slug}` as never}>← {previous.title}</Link>
          ) : (
            <span />
          )}
          {next ? <Link href={`/docs/${next.slug}` as never}>{next.title} →</Link> : <span />}
        </footer>
      </article>

      {sections.length > 1 ? (
        <aside className={styles.toc}>
          <div className={styles.menuCategory}>On this page</div>
          {sections.map((section) => (
            <a key={section.id} href={`#${section.id}`} className={styles.menuLink}>
              {section.text}
            </a>
          ))}
        </aside>
      ) : null}
    </div>
  );
}
