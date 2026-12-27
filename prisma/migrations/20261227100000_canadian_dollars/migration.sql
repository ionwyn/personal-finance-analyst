-- Amounts in another currency are stored in Canadian dollars, with the original beside them.
-- The app converts what's already here (convertWaiting in src/lib/fx/cad.ts), since it takes past rates.
ALTER TABLE "PlaidAccount"
  ADD COLUMN "originalAvailable" DECIMAL(18,2),
  ADD COLUMN "originalCurrent" DECIMAL(18,2),
  ADD COLUMN "fxRate" DECIMAL(24,10);

ALTER TABLE "PlaidTransaction"
  ADD COLUMN "originalAmount" DECIMAL(18,2),
  ADD COLUMN "fxRate" DECIMAL(24,10);

ALTER TABLE "BalanceSnapshot"
  ADD COLUMN "fxRate" DECIMAL(24,10);
