-- Twice-a-month and monthly pay. Cycles are redrawn the next time they're needed, because
-- "cyclesDrawnFor" starts out empty.
ALTER TABLE "UserSettings"
  ADD COLUMN "payFrequency" TEXT NOT NULL DEFAULT 'biweekly',
  ADD COLUMN "payDays" INTEGER[] DEFAULT ARRAY[]::INTEGER[],
  ADD COLUMN "payWeekendRule" TEXT NOT NULL DEFAULT 'before',
  ADD COLUMN "cyclesDrawnFor" TEXT;

UPDATE "UserSettings" SET "payFrequency" = 'weekly' WHERE "payFrequencyDays" = 7;
