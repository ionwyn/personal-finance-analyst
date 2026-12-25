-- CreateEnum
CREATE TYPE "AccessRole" AS ENUM ('MEMBER', 'ANALYST', 'ADMIN', 'OWNER');

-- CreateEnum
CREATE TYPE "AccessAuditAction" AS ENUM ('GRANTED', 'ROLE_CHANGED', 'REVOKED');

-- CreateTable
CREATE TABLE "AccessGrant" (
    "id" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "role" "AccessRole" NOT NULL,
    "invitedBy" TEXT NOT NULL,
    "revokedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AccessGrant_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AccessAudit" (
    "id" TEXT NOT NULL,
    "action" "AccessAuditAction" NOT NULL,
    "actorEmail" TEXT NOT NULL,
    "targetEmail" TEXT NOT NULL,
    "fromRole" "AccessRole",
    "toRole" "AccessRole",
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AccessAudit_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "AccessGrant_email_key" ON "AccessGrant"("email");

-- CreateIndex
CREATE INDEX "AccessAudit_createdAt_idx" ON "AccessAudit"("createdAt");

