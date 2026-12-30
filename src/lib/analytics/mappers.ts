import type { Prisma } from "@prisma/client";

import { isLiabilityType, numberValue } from "@/lib/analytics/dashboard-helpers";
import { originalMoney } from "@/lib/fx/cad";
import type { AccountSummary, InstitutionSummary, PlaidItemSummary } from "@/lib/analytics/types";

type PlaidAccount = Prisma.PlaidAccountGetPayload<object>;
type PlaidItemWithAccounts = Prisma.PlaidItemGetPayload<{ include: { accounts: true } }>;

export function mapAccountSummary(a: PlaidAccount, duplicateIds?: Set<string>): AccountSummary {
  return {
    id: a.id,
    itemId: a.itemId,
    name: a.name,
    officialName: a.officialName,
    type: a.type,
    subtype: a.subtype,
    mask: a.mask,
    availableBalance: numberValue(a.availableBalance),
    currentBalance: numberValue(a.currentBalance),
    originalBalance: originalMoney(a, a.originalCurrent),
    lastBalanceAt: a.lastBalanceAt?.toISOString() ?? null,
    tracked: a.tracked,
    possibleDuplicate: duplicateIds?.has(a.id) ?? false,
  };
}

function basePlaidItemFields(item: PlaidItemWithAccounts): PlaidItemSummary {
  return {
    id: item.id,
    institutionName: item.institutionName ?? item.institutionId ?? "Linked institution",
    institutionId: item.institutionId,
    institutionLogo: item.institutionLogo,
    status: item.status,
    lastSyncAt: item.lastSyncAt?.toISOString() ?? null,
    lastBalanceRefreshAt: item.lastBalanceRefreshAt?.toISOString() ?? null,
    errorCode: item.errorCode,
    errorMessage: item.errorMessage,
    disconnectsAt: item.disconnectsAt?.toISOString() ?? null,
    hasNewAccounts: item.newAccountsAt != null,
  };
}

export function mapPlaidItemSummary(item: PlaidItemWithAccounts): PlaidItemSummary {
  return basePlaidItemFields(item);
}

export function mapInstitutionSummary(
  item: PlaidItemWithAccounts,
  duplicateIds?: Set<string>
): InstitutionSummary {
  const accounts = item.accounts.map((a) => mapAccountSummary(a, duplicateIds));
  const total = accounts.reduce((s, a) => {
    if (!a.tracked) return s;
    // An overdrawn chequing account is negative as it is.
    return s + (isLiabilityType(a.type) ? -Math.abs(a.currentBalance) : a.currentBalance);
  }, 0);
  return { ...basePlaidItemFields(item), total, accounts };
}
