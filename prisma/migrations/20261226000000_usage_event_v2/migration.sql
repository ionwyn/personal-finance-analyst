-- AlterTable
ALTER TABLE "UsageEvent" ADD COLUMN     "device" TEXT,
ADD COLUMN     "occurredAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
ADD COLUMN     "seq" INTEGER,
ADD COLUMN     "version" INTEGER NOT NULL DEFAULT 1;

-- Events from before this knew only when they arrived.
UPDATE "UsageEvent" SET "occurredAt" = "createdAt";

-- DropIndex
DROP INDEX "UsageEvent_actorId_createdAt_idx";

-- CreateIndex
CREATE INDEX "UsageEvent_actorId_occurredAt_idx" ON "UsageEvent"("actorId", "occurredAt");
