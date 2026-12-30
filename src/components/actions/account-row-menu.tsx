"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { ArrowLeftRight, Eye, EyeOff, MoreHorizontal } from "lucide-react";

import { DropdownMenu, type MenuItemDef } from "@/components/ui";
import { requestApi } from "@/lib/client-api";

import { useMessages } from "./messages";

export function AccountRowMenu({
  accountName,
  accountId,
  tracked,
  source = "plaid",
}: {
  accountName: string;
  /** Left out for someone who can't change it, like a demo visitor. */
  accountId?: string;
  tracked?: boolean;
  source?: "plaid" | "snaptrade";
}) {
  const router = useRouter();
  const { say } = useMessages();
  const [busy, setBusy] = useState(false);

  async function setTracked(next: boolean) {
    if (!accountId || busy) return;
    setBusy(true);
    try {
      await requestApi(`/api/${source}/accounts/${accountId}/track`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ tracked: next }),
      });
      router.refresh();
    } catch (error) {
      say(error instanceof Error ? error.message : "Something went wrong. Try again.");
    } finally {
      setBusy(false);
    }
  }

  const items: MenuItemDef[] = [
    {
      id: "view-transactions",
      label: "View transactions",
      icon: <ArrowLeftRight size={12} />,
      onAction: () =>
        router.push(`/app/transactions?account=${encodeURIComponent(accountName)}` as never),
    },
  ];

  if (accountId) {
    items.push({ id: "__sep__", label: "" });
    items.push(
      tracked
        ? {
            id: "untrack",
            label: "Untrack account",
            icon: <EyeOff size={12} />,
            disabled: busy,
            onAction: () => void setTracked(false),
          }
        : {
            id: "track",
            label: "Track account",
            icon: <Eye size={12} />,
            disabled: busy,
            onAction: () => void setTracked(true),
          }
    );
  }

  return (
    <DropdownMenu label="More actions" items={items}>
      <MoreHorizontal size={14} />
    </DropdownMenu>
  );
}
