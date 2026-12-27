import { NextResponse } from "next/server";
import type { z } from "zod";

import { can, type Permission } from "@/lib/access/permissions";
import { getDeploymentMode } from "@/lib/env";
import { prisma } from "@/lib/prisma";
import { getSession } from "@/lib/session";
import { getUserTenant, ownsBrokerageLogin } from "@/lib/tenant";

type ParseJsonOptions = {
  allowEmpty?: boolean;
};

export async function parseJson<TSchema extends z.ZodType>(
  request: Request,
  schema: TSchema,
  options: ParseJsonOptions = {}
): Promise<{ data: z.infer<TSchema> } | { error: NextResponse }> {
  let payload: unknown;

  try {
    const text = await request.text();
    if (text.trim() === "") {
      if (!options.allowEmpty) {
        return invalidBodyResponse(new Error("Invalid body"));
      }
      payload = undefined;
    } else {
      payload = JSON.parse(text);
    }
  } catch (error) {
    return invalidBodyResponse(error);
  }

  const parsed = schema.safeParse(payload);
  if (!parsed.success) {
    return invalidBodyResponse(parsed.error);
  }

  return { data: parsed.data };
}

function invalidBodyResponse(error: unknown) {
  return {
    error: NextResponse.json(
      { error: error instanceof Error ? error.message : "Invalid body" },
      { status: 400 }
    ),
  };
}

/** The page shows "Confirm it's you" when it sees this code. */
export const passkeyRequired = () =>
  NextResponse.json(
    { error: "Confirm it's you with your passkey first.", code: "PASSKEY_REQUIRED" },
    { status: 403 }
  );

/**
 * For sensitive actions: being signed in isn't enough, the passkey was used just now.
 * Routes that already hold a session check `isFresh` on it instead.
 */
export async function requireFreshPasskey() {
  const session = await getSession();
  if (!session) {
    return { error: NextResponse.json({ error: "Unauthorized" }, { status: 401 }) };
  }
  return session.isFresh ? { session } : { error: passkeyRequired() };
}

export async function requireUserTenant() {
  const session = await getSession();
  if (!session?.user?.id) {
    return { error: NextResponse.json({ error: "Unauthorized" }, { status: 401 }) };
  }

  const tenant = await getUserTenant(session.user.id);
  if (!tenant) {
    return { error: NextResponse.json({ error: "Tenant not found" }, { status: 404 }) };
  }

  return { session, tenant };
}

/**
 * For routes under /api/admin. Anyone without the permission gets "not found", so
 * the answer doesn't reveal that there is something here to look for.
 */
export async function requirePermission(permission: Permission) {
  const refused = { error: NextResponse.json({ error: "Not found" }, { status: 404 }) };
  if (getDeploymentMode() === "demo") return refused;

  const session = await getSession();
  if (!session) return refused;
  const { email, role } = session.user;
  if (!email || !can(role, permission)) return refused;
  return { session, actor: { email, role } };
}

/** SnapTrade has one login for the whole app, and it is the owner's. */
export async function requireBrokerageTenant() {
  const auth = await requireUserTenant();
  if ("error" in auth) return auth;
  if (!ownsBrokerageLogin(auth.tenant)) {
    return {
      error: NextResponse.json(
        { error: "Brokerage linking isn't available in this workspace." },
        { status: 403 }
      ),
    };
  }
  return auth;
}

/** A bank that was disconnected can only be deleted, not synced or repaired. */
export async function requireOwnedPlaidItem(
  itemId: string,
  { allowDisconnected = false }: { allowDisconnected?: boolean } = {}
) {
  const auth = await requireUserTenant();
  if ("error" in auth) return auth;

  const item = await prisma.plaidItem.findFirst({
    where: {
      id: itemId,
      tenantId: auth.tenant.id,
    },
    include: {
      tenant: true,
    },
  });

  if (!item) {
    return { error: NextResponse.json({ error: "Plaid Item not found" }, { status: 404 }) };
  }
  if (item.status === "DISCONNECTED" && !allowDisconnected) {
    return {
      error: NextResponse.json(
        { error: "This bank was disconnected. Link it again to carry on." },
        { status: 409 }
      ),
    };
  }

  return { ...auth, item };
}

export async function requireOwnedPlaidAccount(accountId: string) {
  const auth = await requireUserTenant();
  if ("error" in auth) return auth;

  const account = await prisma.plaidAccount.findFirst({
    where: {
      id: accountId,
      tenantId: auth.tenant.id,
    },
  });

  if (!account) {
    return { error: NextResponse.json({ error: "Plaid account not found" }, { status: 404 }) };
  }

  return { ...auth, account };
}

export async function requireOwnedSnapTradeConnection(connectionId: string) {
  const auth = await requireUserTenant();
  if ("error" in auth) return auth;

  const connection = await prisma.snapTradeConnection.findFirst({
    where: {
      id: connectionId,
      tenantId: auth.tenant.id,
    },
  });

  if (!connection) {
    return {
      error: NextResponse.json({ error: "SnapTrade connection not found" }, { status: 404 }),
    };
  }

  return { ...auth, connection };
}

export async function requireOwnedSnapTradeAccount(accountId: string) {
  const auth = await requireUserTenant();
  if ("error" in auth) return auth;

  const account = await prisma.snapTradeAccount.findFirst({
    where: {
      id: accountId,
      tenantId: auth.tenant.id,
    },
  });

  if (!account) {
    return { error: NextResponse.json({ error: "SnapTrade account not found" }, { status: 404 }) };
  }

  return { ...auth, account };
}

export async function requireOwnedSnapTradeLogo(logoId: string) {
  const auth = await requireUserTenant();
  if ("error" in auth) return auth;

  const position = await prisma.snapTradePosition.findFirst({
    where: {
      tenantId: auth.tenant.id,
      logoId,
    },
    select: { id: true },
  });

  if (!position) {
    return { error: NextResponse.json({ error: "SnapTrade logo not found" }, { status: 404 }) };
  }

  return { ...auth, logoId };
}
