import { redirect } from "next/navigation";

import { AuthPanel } from "@/components/features/auth/auth-panel";
import { FinishSetup } from "@/components/features/auth/finish-setup";
import { SessionGuard } from "@/components/layout/session-guard";
import { formatDate } from "@/lib/format";
import { prisma } from "@/lib/prisma";
import { getSession } from "@/lib/session";

export const dynamic = "force-dynamic";

export default async function FinishSetupPage() {
  const session = await getSession();
  if (!session) redirect("/signin?next=/setup/finish");

  const userId = session.user.id;
  const [code, passkeys] = await Promise.all([
    prisma.recoveryCode.findUnique({ where: { userId } }),
    prisma.passkey.findMany({ where: { userId }, orderBy: { createdAt: "asc" } }),
  ]);

  return (
    <AuthPanel title="Keep your way back in">
      <SessionGuard locksIn={session.locksIn} />
      <FinishSetup
        codeMadeOn={code && formatDate(code.createdAt)}
        passkeys={passkeys.map(({ id, name, createdAt }) => ({
          id,
          name: name ?? "Passkey",
          addedOn: formatDate(createdAt),
        }))}
      />
    </AuthPanel>
  );
}
