"use client";

import { ErrorPage } from "@/components/shared/error-page";

export default function RootError(props: { error: unknown; retry: () => void }) {
  return (
    <main className="center-shell">
      <ErrorPage {...props} />
    </main>
  );
}
