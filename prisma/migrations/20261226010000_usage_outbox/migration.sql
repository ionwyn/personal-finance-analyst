-- Events wait here until the event platform has them. The column starts empty, so
-- earlier events that people agreed to are sent as well.
ALTER TABLE "UsageEvent" ADD COLUMN "forwardedAt" TIMESTAMP(3);

CREATE INDEX "UsageEvent_forwardedAt_createdAt_idx" ON "UsageEvent"("forwardedAt", "createdAt");

-- Ids whose copies the platform still has to delete.
CREATE TABLE "TelemetryErasure" (
    "actorId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "TelemetryErasure_pkey" PRIMARY KEY ("actorId")
);
