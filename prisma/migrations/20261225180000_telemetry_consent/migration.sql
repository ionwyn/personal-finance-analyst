-- CreateEnum
CREATE TYPE "TelemetryConsentAction" AS ENUM ('ENABLED', 'DISABLED', 'ERASED');

-- AlterTable
ALTER TABLE "UsageEvent" ADD COLUMN     "actorId" TEXT;

-- CreateTable
CREATE TABLE "TelemetryIdentity" (
    "userId" TEXT NOT NULL,
    "actorId" TEXT NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT false,
    "policyVersion" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "TelemetryIdentity_pkey" PRIMARY KEY ("userId")
);

-- CreateTable
CREATE TABLE "TelemetryConsentLog" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "action" "TelemetryConsentAction" NOT NULL,
    "policyVersion" INTEGER NOT NULL,
    "source" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "TelemetryConsentLog_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "TelemetryIdentity_actorId_key" ON "TelemetryIdentity"("actorId");

-- CreateIndex
CREATE INDEX "TelemetryConsentLog_userId_createdAt_idx" ON "TelemetryConsentLog"("userId", "createdAt");

-- CreateIndex
CREATE INDEX "UsageEvent_actorId_createdAt_idx" ON "UsageEvent"("actorId", "createdAt");

-- AddForeignKey
ALTER TABLE "UsageEvent" ADD CONSTRAINT "UsageEvent_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "TelemetryIdentity"("actorId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TelemetryIdentity" ADD CONSTRAINT "TelemetryIdentity_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TelemetryConsentLog" ADD CONSTRAINT "TelemetryConsentLog_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

