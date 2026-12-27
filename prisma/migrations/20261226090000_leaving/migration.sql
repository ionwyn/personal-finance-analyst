-- Taking someone's access away disconnects their banks, and deletes their data 30 days later.
ALTER TYPE "PlaidItemStatus" ADD VALUE 'DISCONNECTED';
ALTER TYPE "AccessAuditAction" ADD VALUE 'ACCOUNT_DELETED';
ALTER TYPE "AccessAuditAction" ADD VALUE 'DATA_DELETED';

ALTER TABLE "AccessGrant" ADD COLUMN "deleteAfter" TIMESTAMP(3);
-- People removed before this existed get the full 30 days as well.
UPDATE "AccessGrant" SET "deleteAfter" = CURRENT_TIMESTAMP + INTERVAL '30 days' WHERE "revokedAt" IS NOT NULL;

CREATE TABLE "PlaidRevocation" (
    "id" TEXT NOT NULL,
    "accessTokenEncrypted" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PlaidRevocation_pkey" PRIMARY KEY ("id")
);
