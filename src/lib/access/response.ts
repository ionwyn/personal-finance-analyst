import { NextResponse } from "next/server";

import type { TeamError, TeamResult } from "@/lib/access/team";

const ERRORS: Record<TeamError, { status: number; error: string }> = {
  forbidden: { status: 403, error: "Your role can't make that change." },
  "not-found": { status: 404, error: "That person no longer has access. Reload the page." },
  self: { status: 400, error: "You can't change your own access." },
  owner: { status: 400, error: "That address is already the owner." },
  exists: { status: 409, error: "That person already has access. Change their role instead." },
};

export function teamResponse(result: TeamResult) {
  if (result.ok) return NextResponse.json({ ok: true });
  const { status, error } = ERRORS[result.reason];
  return NextResponse.json({ error }, { status });
}
