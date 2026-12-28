import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { AuthPanel } from "@/components/features/auth/auth-panel";
import styles from "@/components/features/auth/auth.module.scss";
import { RecoverForm } from "@/components/features/auth/recover-form";
import { getDeploymentMode } from "@/lib/env";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Use your recovery code" };

export default function RecoverPage() {
  if (getDeploymentMode() === "demo") notFound();
  return (
    <AuthPanel title="Use your recovery code">
      <p>
        It lets you create a new passkey. The code then stops working, and you&rsquo;re signed out
        everywhere else.
      </p>
      <RecoverForm />
      <p>No code? Ask whoever runs this app for a setup link.</p>
      <div className={styles.links}>
        <Link href="/signin">Back to sign in</Link>
      </div>
    </AuthPanel>
  );
}
