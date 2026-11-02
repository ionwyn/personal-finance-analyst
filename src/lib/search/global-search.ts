import type { Prisma } from "@prisma/client";

import { prisma } from "@/lib/prisma";

import {
  MIN_QUERY_LENGTH,
  merchantHref,
  parseAmountQuery,
  transactionHref,
  type GlobalSearchResult,
} from "./shared";

/** Tenant-scoped search over transactions and merchants (all history). */
export async function searchTenant(
  tenantId: string,
  rawQuery: string,
  opts: { transactionLimit?: number; merchantLimit?: number } = {}
): Promise<GlobalSearchResult> {
  const query = rawQuery.trim().slice(0, 100);
  const empty = { query, transactions: [], transactionTotal: 0, merchants: [] };
  if (query.length < MIN_QUERY_LENGTH) return empty;

  const transactionLimit = opts.transactionLimit ?? 6;
  const merchantLimit = opts.merchantLimit ?? 4;
  const amount = parseAmountQuery(query);

  const base: Prisma.PlaidTransactionWhereInput = {
    tenantId,
    removed: false,
    account: { is: { tracked: true } },
  };

  const textMatch: Prisma.PlaidTransactionWhereInput[] = [
    { name: { contains: query, mode: "insensitive" } },
    { merchantName: { contains: query, mode: "insensitive" } },
  ];
  const txWhere: Prisma.PlaidTransactionWhereInput = {
    ...base,
    OR: amount !== null ? [...textMatch, { amount: { in: [amount, -amount] } }] : textMatch,
  };

  const [rows, transactionTotal, merchantGroups] = await Promise.all([
    prisma.plaidTransaction.findMany({
      where: txWhere,
      orderBy: { date: "desc" },
      take: transactionLimit,
      select: {
        id: true,
        name: true,
        merchantName: true,
        date: true,
        amount: true,
        pending: true,
        account: { select: { name: true } },
      },
    }),
    prisma.plaidTransaction.count({ where: txWhere }),
    amount !== null
      ? Promise.resolve([])
      : prisma.plaidTransaction.groupBy({
          by: ["merchantName"],
          where: { ...base, merchantName: { contains: query, mode: "insensitive" } },
          _count: { _all: true },
          _sum: { amount: true },
          _max: { date: true },
          orderBy: { _count: { merchantName: "desc" } },
          take: merchantLimit,
        }),
  ]);

  return {
    query,
    transactionTotal,
    transactions: rows.map((t) => ({
      id: t.id,
      name: t.merchantName ?? t.name,
      account: t.account.name,
      date: t.date.toISOString(),
      amount: Number(t.amount),
      pending: t.pending,
      href: transactionHref({ name: t.merchantName ?? t.name, date: t.date }),
    })),
    merchants: merchantGroups
      .filter((g) => g.merchantName)
      .map((g) => ({
        name: g.merchantName as string,
        count: g._count._all,
        net: Number(g._sum.amount ?? 0),
        lastDate: g._max.date?.toISOString() ?? null,
        href: merchantHref(g.merchantName as string),
      })),
  };
}
