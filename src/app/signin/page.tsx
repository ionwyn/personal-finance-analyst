import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";

import { AuthPanel } from "@/components/features/auth/auth-panel";
import styles from "@/components/features/auth/auth.module.scss";
import { SignInForm } from "@/components/features/auth/sign-in-form";
import { safeNextPath } from "@/lib/auth/next-path";
import { authSettingsProblem } from "@/lib/auth/settings";
import { getDeploymentMode } from "@/lib/env";
import { logger } from "@/lib/logger";
import { prisma } from "@/lib/prisma";
import { getSession } from "@/lib/session";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Sign in" };

export default async function SignInPage({
  searchParams,
}: {
  searchParams: Promise<{
    next?: string | string[];
    locked?: string;
    closed?: string;
    deleted?: string;
  }>;
}) {
  // The public demo has no real data and no accounts: there is nothing to sign in to.
  if (getDeploymentMode() === "demo") redirect("/app");

  const { next, locked, closed, deleted } = await searchParams;
  const session = await getSession();
  if (session) {
    const code = await prisma.recoveryCode.findUnique({ where: { userId: session.user.id } });
    redirect(code ? safeNextPath(next) : "/setup/finish");
  }

  const problem = authSettingsProblem();
  if (problem) logger.error({ problem }, "sign-in is off until its settings are fixed");

  return (
    <AuthPanel
      title={
        closed
          ? "Workspace closed"
          : deleted
            ? "Account deleted"
            : locked
              ? "Locked"
              : "Sign in to your finance workspace"
      }
    >
      <p>
        {closed
          ? "Your data and your sign-in are deleted. You can remove this app's passkey from your device. To come back, ask the app's owner for a new setup link."
          : deleted
            ? "Your sign-in and everything that was only yours are deleted. The shared accounts stay with the owner. You can remove this app's passkey from your device."
            : locked
              ? "The app locks after an hour without activity, and a day after you sign in."
              : "This app is private. Only people its owner has added can sign in."}
      </p>
      {problem ? (
        <p className="form-error" role="alert">
          Sign-in isn&rsquo;t set up yet. The app&rsquo;s logs say what is missing.
        </p>
      ) : (
        <SignInForm label={locked ? "Unlock" : "Sign in with a passkey"} />
      )}
      <div className={styles.links}>
        <Link href="/recover">Can&rsquo;t use your passkey?</Link>
        <Link href="https://finance-demo.ionwyn.com/app">View public demo →</Link>
      </div>
    </AuthPanel>
  );
}
