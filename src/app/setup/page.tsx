import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { AuthPanel } from "@/components/features/auth/auth-panel";
import { SetupForm } from "@/components/features/auth/setup-form";
import { getDeploymentMode } from "@/lib/env";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Create your passkey" };

export default function SetupPage() {
  if (getDeploymentMode() === "demo") notFound();
  return (
    <AuthPanel title="Create your passkey">
      <SetupForm />
    </AuthPanel>
  );
}
