import type { ReactNode } from "react";

import { SessionAppShell } from "@/components/layout/session-app-shell";
import { requirePagePermission } from "@/lib/access/page";

export const dynamic = "force-dynamic";

export default async function AdminLayout({ children }: { children: ReactNode }) {
  const { session } = await requirePagePermission("admin:open");
  return (
    <SessionAppShell session={session} isDemo={false}>
      {children}
    </SessionAppShell>
  );
}
