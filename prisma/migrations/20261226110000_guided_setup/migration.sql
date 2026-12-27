-- The dashboard's setup guide. Whoever already set a payday knows their way around.
ALTER TABLE "UserSettings"
  ADD COLUMN "setupStepsDone" TEXT[] DEFAULT ARRAY[]::TEXT[],
  ADD COLUMN "setupFinishedAt" TIMESTAMP(3);

UPDATE "UserSettings" SET "setupFinishedAt" = CURRENT_TIMESTAMP WHERE "lastPaycheckDate" IS NOT NULL;
