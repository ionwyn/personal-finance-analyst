import type { Metadata } from "next";
import Link from "next/link";

import { PageProblem } from "@/components/shared/page-problem";

export const metadata: Metadata = { title: "Page not found · WYN Financial" };

export default function NotFound() {
  return (
    <main className="center-shell">
      <PageProblem
        title="There’s no page here"
        actions={
          <Link className="btn btn-primary" href="/">
            Go to the start
          </Link>
        }
      >
        <p>The address may be mistyped, or the page has moved or been removed.</p>
      </PageProblem>
    </main>
  );
}
