"use client";

import Link from "next/link";

import { Button } from "@/components/ui/button";

import { PageProblem } from "./page-problem";

/**
 * What an error.tsx shows. It never shows the message itself, which can hold anything;
 * the code is how Next.js marks the same error in the server's log.
 */
export function ErrorPage({ error, retry }: { error: unknown; retry: () => void }) {
  const code = (error as { digest?: string } | null)?.digest;
  return (
    <PageProblem
      title="This page didn’t load"
      actions={
        <>
          <Button variant="primary" onClick={() => retry()}>
            Try again
          </Button>
          <Link className="btn" href="/app?home=1">
            Go to the dashboard
          </Link>
        </>
      }
    >
      <p>Something went wrong on our side. Your data is safe, and trying again often helps.</p>
      {code ? (
        <p>
          If it keeps happening, give this code to the person who runs the app: <code>{code}</code>
        </p>
      ) : null}
    </PageProblem>
  );
}
