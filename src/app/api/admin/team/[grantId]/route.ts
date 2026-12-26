import { z } from "zod";

import { ACCESS_ROLES, type AccessRole } from "@/lib/access/permissions";
import { teamResponse } from "@/lib/access/response";
import { updateAccess } from "@/lib/access/team";
import { parseJson, passkeyRequired, requirePermission } from "@/lib/http";
import { validateRequestOrigin } from "@/lib/origin";

type Context = { params: Promise<{ grantId: string }> };

const bodySchema = z.strictObject({ role: z.enum(ACCESS_ROLES) });

async function change(
  request: Request,
  context: Context,
  readRole: () => Promise<{ data: { role: AccessRole | null } } | { error: Response }>
) {
  const invalidOrigin = validateRequestOrigin(request);
  if (invalidOrigin) return invalidOrigin;

  const auth = await requirePermission("team:manage");
  if ("error" in auth) return auth.error;
  if (!auth.session.isFresh) return passkeyRequired();

  const parsed = await readRole();
  if ("error" in parsed) return parsed.error;

  const { grantId } = await context.params;
  return teamResponse(await updateAccess(auth.actor, grantId, parsed.data.role));
}

export const PATCH = (request: Request, context: Context) =>
  change(request, context, () => parseJson(request, bodySchema));

/** Takes someone's access away and signs them out. */
export const DELETE = (request: Request, context: Context) =>
  change(request, context, async () => ({ data: { role: null } }));
