-- CreateEnum
CREATE TYPE "ExperimentStatus" AS ENUM ('OFF', 'RUNNING', 'ON');

-- CreateTable
CREATE TABLE "Experiment" (
    "id" TEXT NOT NULL,
    "status" "ExperimentStatus" NOT NULL DEFAULT 'OFF',
    "run" INTEGER NOT NULL DEFAULT 0,
    "share" INTEGER NOT NULL DEFAULT 100,
    "startedAt" TIMESTAMP(3),
    "endedAt" TIMESTAMP(3),
    "changedBy" TEXT NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Experiment_pkey" PRIMARY KEY ("id")
);

