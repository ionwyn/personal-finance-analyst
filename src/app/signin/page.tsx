import { getServerSession } from "next-auth";
import Link from "next/link";
import { redirect } from "next/navigation";

import { AuthButton } from "@/components/auth-button";
import { authOptions } from "@/lib/auth";
import { getDeploymentMode } from "@/lib/env";

export const dynamic = "force-dynamic";

const ERROR_MESSAGES: Record<string, string> = {
  "no-allowlist": "Nobody can sign in until ADMIN_EMAILS lists at least one email address.",
  AccessDenied: "That GitHub account isn't on this workspace's allowlist.",
};

export default async function SignInPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string }>;
}) {
  const session = await getServerSession(authOptions);
  if (session) redirect("/app");

  // The public demo has no GitHub OAuth and no real data — there is nothing to
  // sign in to, so point visitors straight at the demo workspace.
  if (getDeploymentMode() === "demo") redirect("/app");

  const { error } = await searchParams;
  const errorMessage = error
    ? (ERROR_MESSAGES[error] ?? "Sign-in didn't complete. Please try again.")
    : null;
  const configured = Boolean(process.env.GITHUB_ID && process.env.GITHUB_SECRET);

  return (
    <main className="center-shell">
      <section className="signin-panel">
        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
          <div className="brand-mark">WYN</div>
          <div className="brand-name">WYN Financial Ltd.</div>
        </div>
        <p className="eyebrow">Private workspace</p>
        <h1>Sign in to your finance workspace</h1>
        <p>
          This is a private workspace. Only the GitHub accounts listed in <code>ADMIN_EMAILS</code>{" "}
          can open it.
        </p>
        {errorMessage ? (
          <p className="form-error" role="alert">
            {errorMessage}
          </p>
        ) : null}
        {configured ? (
          <AuthButton />
        ) : (
          <p className="form-error">GitHub OAuth is not configured yet.</p>
        )}
        <div
          style={{
            marginTop: 8,
            fontSize: 11,
            color: "var(--text-3)",
            display: "flex",
            justifyContent: "space-between",
          }}
        >
          <Link href="https://finance-demo.ionwyn.com/app" style={{ color: "var(--text-2)" }}>
            View public demo →
          </Link>
          <span style={{ fontFamily: "var(--font-mono)" }}>local · encrypted-at-rest</span>
        </div>
      </section>
    </main>
  );
}
