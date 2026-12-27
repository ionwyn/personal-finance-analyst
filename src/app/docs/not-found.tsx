import Link from "next/link";

import { PageProblem } from "@/components/shared/page-problem";

export default function GuideNotFound() {
  return (
    <PageProblem
      title="There’s no such guide"
      actions={
        <Link className="btn btn-primary" href="/docs">
          See all guides
        </Link>
      }
    >
      <p>It may have been renamed or joined with another one.</p>
    </PageProblem>
  );
}
