import Link from "next/link";

import { PageProblem } from "@/components/shared/page-problem";

export default function AppNotFound() {
  return (
    <PageProblem
      title="There’s nothing here"
      actions={
        <>
          <Link className="btn btn-primary" href="/app?home=1">
            Go to the dashboard
          </Link>
          <Link className="btn" href="/app/search">
            Search
          </Link>
        </>
      }
    >
      <p>The address may be mistyped, or what was here isn’t available to you.</p>
    </PageProblem>
  );
}
