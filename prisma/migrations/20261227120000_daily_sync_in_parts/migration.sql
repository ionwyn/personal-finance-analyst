-- AlterTable
ALTER TABLE "PlaidItem" ADD COLUMN "scheduledSyncAt" TIMESTAMP(3);

-- CreateIndex
CREATE INDEX "PlaidItem_scheduledSyncAt_idx" ON "PlaidItem"("scheduledSyncAt");
