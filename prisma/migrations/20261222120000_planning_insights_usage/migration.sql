-- Planning (debts, plan assumptions), dismissed insights, and first-party usage
-- analytics. Only adds; nothing existing is changed or removed.

ALTER TABLE "UserSettings" ADD COLUMN "usageAnalytics" BOOLEAN NOT NULL DEFAULT true;

CREATE TABLE "Debt" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "accountId" TEXT,
    "name" TEXT NOT NULL,
    "balance" DECIMAL(18,2),
    "aprPct" DECIMAL(6,3) NOT NULL,
    "minPayment" DECIMAL(18,2) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Debt_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "FinancialPlan" (
    "tenantId" TEXT NOT NULL,
    "lowBalanceAlert" DECIMAL(18,2) NOT NULL DEFAULT 500,
    "extraDebtPayment" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "currentAge" INTEGER,
    "monthlyContribution" DECIMAL(18,2),
    "annualSpending" DECIMAL(18,2),
    "annualReturnPct" DECIMAL(5,2) NOT NULL DEFAULT 6,
    "inflationPct" DECIMAL(5,2) NOT NULL DEFAULT 2.1,
    "withdrawalRatePct" DECIMAL(5,2) NOT NULL DEFAULT 4,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "FinancialPlan_pkey" PRIMARY KEY ("tenantId")
);

CREATE TABLE "InsightDismissal" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "dismissedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "InsightDismissal_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "UsageEvent" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "path" TEXT,
    "props" JSONB,
    "sessionId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "UsageEvent_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "Debt_accountId_key" ON "Debt"("accountId");
CREATE INDEX "Debt_tenantId_idx" ON "Debt"("tenantId");
CREATE UNIQUE INDEX "InsightDismissal_tenantId_key_key" ON "InsightDismissal"("tenantId", "key");
CREATE INDEX "UsageEvent_tenantId_createdAt_idx" ON "UsageEvent"("tenantId", "createdAt");

ALTER TABLE "Debt" ADD CONSTRAINT "Debt_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "Debt" ADD CONSTRAINT "Debt_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "PlaidAccount"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "FinancialPlan" ADD CONSTRAINT "FinancialPlan_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "InsightDismissal" ADD CONSTRAINT "InsightDismissal_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "UsageEvent" ADD CONSTRAINT "UsageEvent_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;
