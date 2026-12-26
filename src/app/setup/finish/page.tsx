import { redirect } from "next/navigation";

import { AuthPanel } from "@/components/features/auth/auth-panel";
import { FinishSetup } from "@/components/features/auth/finish-setup";
import { SessionGuard } from "@/components/layout/session-guard";
import { getSignInMethods } from "@/lib/auth/overview";
import { getSession } from "@/lib/session";
import { inVisitorZone } from "@/lib/visitor-zone";

export const dynamic = "force-dynamic";

export default async function FinishSetupPage() {
  const session = await getSession();
  if (!session) redirect("/signin?next=/setup/finish");

  const methods = await inVisitorZone(() => getSignInMethods(session.user.id));

  return (
    <AuthPanel title="Keep your way back in">
      <SessionGuard locksIn={session.locksIn} />
      <FinishSetup {...methods} />
    </AuthPanel>
  );
}
