-- CreateEnum
CREATE TYPE "ToolMethod" AS ENUM ('MODEL', 'POPULARITY');

-- AlterTable
ALTER TABLE "TelemetryIdentity" ADD COLUMN     "tipsOffAt" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "ToolModel" (
    "id" TEXT NOT NULL DEFAULT 'live',
    "method" "ToolMethod" NOT NULL,
    "weights" JSONB NOT NULL,
    "learnedFrom" INTEGER NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ToolModel_pkey" PRIMARY KEY ("id")
);

