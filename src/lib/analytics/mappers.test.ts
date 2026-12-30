import { Prisma } from "@prisma/client";
import { expect, it } from "vitest";

import { mapInstitutionSummary } from "@/lib/analytics/mappers";

it("adds up a bank's accounts, with money owed and overdrafts taken off", () => {
  const account = (type: string, balance: number, tracked = true) => ({
    id: `${type}${balance}`,
    type,
    tracked,
    currentBalance: new Prisma.Decimal(balance),
  });
  const bank = {
    accounts: [
      account("depository", 500),
      account("depository", -40), // overdrawn
      account("credit", 100),
      account("depository", 999, false),
    ],
  } as unknown as Parameters<typeof mapInstitutionSummary>[0];

  expect(mapInstitutionSummary(bank).total).toBe(360);
});
