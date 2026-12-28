import type { Metadata } from "next";

import { MarketsView } from "@/components/features/markets/markets-view";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Markets" };

// No top-level await: MarketsView renders its header immediately and streams each
// data panel via its own <Suspense> boundary.
export default function MarketsPage() {
  return <MarketsView />;
}
