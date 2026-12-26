import { NextResponse } from "next/server";

import { getDeploymentMode } from "@/lib/env";
import { requireFreshPasskey } from "@/lib/http";

/**
 * Whether a passkey was used just now. Downloads are ordinary links, which can't show
 * "Confirm it's you", so the page asks here first. The download checks again by itself.
 */
export async function GET() {
  // Nobody signs in there, and its data is made up.
  if (getDeploymentMode() !== "demo") {
    const auth = await requireFreshPasskey();
    if ("error" in auth) return auth.error;
  }
  return NextResponse.json({ ok: true }, { headers: { "Cache-Control": "no-store" } });
}
