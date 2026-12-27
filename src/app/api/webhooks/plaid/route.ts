import { SyncSource } from "@prisma/client";
import { after, NextResponse } from "next/server";

import { assertWebhookConfig } from "@/lib/env";
import { setLogContext, withRequestLogging } from "@/lib/logger";
import { notifyWorkspace } from "@/lib/notifications/check";
import { prisma } from "@/lib/prisma";
import { handleItemEvent, type ItemEvent } from "@/lib/plaid/item-events";
import { syncPlaidItem } from "@/lib/plaid/sync";
import { verifyPlaidWebhook } from "@/lib/plaid/webhook";
import { rateLimitRequest } from "@/lib/rate-limit";

type PlaidWebhookBody = ItemEvent & { webhook_type?: string; item_id?: string };

const MAX_WEBHOOK_BODY_BYTES = 256 * 1024;

export async function POST(request: Request) {
  return withRequestLogging(
    request,
    { route: "/api/webhooks/plaid", provider: "plaid", syncSource: "webhook" },
    async () => {
      const limited = await rateLimitRequest(request, {
        keyPrefix: "webhooks:plaid",
        limit: 120,
        windowMs: 60_000,
      });
      if (limited) return limited;

      assertWebhookConfig();

      const rawBody = await request.text();
      if (new TextEncoder().encode(rawBody).byteLength > MAX_WEBHOOK_BODY_BYTES) {
        return NextResponse.json({ error: "Webhook body too large" }, { status: 413 });
      }

      const signedJwt = request.headers.get("plaid-verification");

      const verified = await verifyPlaidWebhook(rawBody, signedJwt);
      if (!verified) {
        return NextResponse.json({ error: "Invalid Plaid webhook signature" }, { status: 401 });
      }

      let body: PlaidWebhookBody;
      try {
        body = JSON.parse(rawBody) as PlaidWebhookBody;
      } catch {
        return NextResponse.json({ error: "Invalid webhook JSON" }, { status: 400 });
      }

      const item = body.item_id
        ? await prisma.plaidItem.findUnique({ where: { plaidItemId: body.item_id } })
        : null;

      if (item && item.status !== "DISCONNECTED") {
        setLogContext({ tenantId: item.tenantId });
        if (
          body.webhook_type === "TRANSACTIONS" &&
          body.webhook_code === "SYNC_UPDATES_AVAILABLE"
        ) {
          await syncPlaidItem(item.id, SyncSource.WEBHOOK);
          after(() => notifyWorkspace(item.tenantId));
        } else if (body.webhook_type === "ITEM") {
          await handleItemEvent(item, body);
          after(() => notifyWorkspace(item.tenantId));
        }
      }

      return NextResponse.json({ ok: true });
    }
  );
}
