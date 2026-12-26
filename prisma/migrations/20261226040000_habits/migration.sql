-- CreateEnum
CREATE TYPE "HabitEventKind" AS ENUM ('PORTFOLIO_CHECK', 'RESEARCH', 'WATCH_ADDED', 'WATCH_REMOVED');

-- CreateEnum
CREATE TYPE "DecisionAction" AS ENUM ('BUY', 'SELL', 'WAIT');

-- CreateEnum
CREATE TYPE "DecisionSureness" AS ENUM ('GUESS', 'FAIRLY', 'VERY');

-- CreateEnum
CREATE TYPE "DecisionVerdict" AS ENUM ('RIGHT', 'WRONG', 'UNCLEAR');

-- CreateTable
CREATE TABLE "HabitTracking" (
    "userId" TEXT NOT NULL,
    "since" TIMESTAMP(3),

    CONSTRAINT "HabitTracking_pkey" PRIMARY KEY ("userId")
);

-- CreateTable
CREATE TABLE "HabitPeriod" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "startedAt" TIMESTAMP(3) NOT NULL,
    "endedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "HabitPeriod_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "HabitEvent" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "kind" "HabitEventKind" NOT NULL,
    "symbol" TEXT,
    "seconds" INTEGER,
    "occurredAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "HabitEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DecisionNote" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "action" "DecisionAction" NOT NULL,
    "symbol" TEXT,
    "reason" TEXT NOT NULL,
    "sureness" "DecisionSureness" NOT NULL,
    "reviewOn" DATE NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "verdict" "DecisionVerdict",
    "lesson" TEXT,
    "reviewedAt" TIMESTAMP(3),

    CONSTRAINT "DecisionNote_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "HabitPeriod_userId_startedAt_idx" ON "HabitPeriod"("userId", "startedAt");

-- CreateIndex
CREATE INDEX "HabitEvent_userId_occurredAt_idx" ON "HabitEvent"("userId", "occurredAt");

-- CreateIndex
CREATE INDEX "DecisionNote_userId_createdAt_idx" ON "DecisionNote"("userId", "createdAt");

-- AddForeignKey
ALTER TABLE "HabitTracking" ADD CONSTRAINT "HabitTracking_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "HabitPeriod" ADD CONSTRAINT "HabitPeriod_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "HabitEvent" ADD CONSTRAINT "HabitEvent_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DecisionNote" ADD CONSTRAINT "DecisionNote_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

