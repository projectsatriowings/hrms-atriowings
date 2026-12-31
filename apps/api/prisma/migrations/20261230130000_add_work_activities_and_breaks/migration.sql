-- CreateEnum
CREATE TYPE "WorkActivityCategory" AS ENUM (
    'development_programming',
    'debugging_testing',
    'research_analysis',
    'client_call',
    'internal_team_discussion',
    'external_meeting',
    'document_reading_review',
    'documentation_report_preparation',
    'video_editing',
    'graphic_design',
    'excel_data_entry',
    'telecalling',
    'marketing_lead_generation',
    'field_visit',
    'training_learning',
    'administrative_work',
    'other'
);

-- CreateEnum
CREATE TYPE "WorkActivitySource" AS ENUM ('manual', 'desktop_agent', 'browser_extension');

-- CreateEnum
CREATE TYPE "WorkBreakCategory" AS ENUM ('tea', 'lunch', 'personal', 'other');

-- CreateEnum
CREATE TYPE "IdleClassification" AS ENUM ('unclassified', 'idle', 'break', 'offline_work');

-- CreateTable
CREATE TABLE "WorkActivity" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "employeeId" TEXT NOT NULL,
    "sessionId" TEXT NOT NULL,
    "source" "WorkActivitySource" NOT NULL DEFAULT 'manual',
    "category" "WorkActivityCategory" NOT NULL,
    "description" TEXT NOT NULL,
    "notes" TEXT,
    "taskId" TEXT,
    "customerId" TEXT,
    "projectName" TEXT,
    "startedAt" TIMESTAMP(3) NOT NULL,
    "endedAt" TIMESTAMP(3),
    "durationMinutes" INTEGER NOT NULL DEFAULT 0,
    "isManualSubmission" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "WorkActivity_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WorkBreak" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "employeeId" TEXT NOT NULL,
    "sessionId" TEXT NOT NULL,
    "category" "WorkBreakCategory" NOT NULL,
    "note" TEXT,
    "startedAt" TIMESTAMP(3) NOT NULL,
    "endedAt" TIMESTAMP(3),
    "durationMinutes" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "WorkBreak_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WorkIdleInterval" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "employeeId" TEXT NOT NULL,
    "sessionId" TEXT NOT NULL,
    "startedAt" TIMESTAMP(3) NOT NULL,
    "endedAt" TIMESTAMP(3) NOT NULL,
    "durationMinutes" INTEGER NOT NULL,
    "classification" "IdleClassification" NOT NULL DEFAULT 'unclassified',
    "note" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "WorkIdleInterval_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "WorkActivity_sessionId_startedAt_idx" ON "WorkActivity"("sessionId", "startedAt");

-- CreateIndex
CREATE INDEX "WorkActivity_companyId_employeeId_startedAt_idx" ON "WorkActivity"("companyId", "employeeId", "startedAt");

-- CreateIndex
CREATE INDEX "WorkBreak_sessionId_startedAt_idx" ON "WorkBreak"("sessionId", "startedAt");

-- CreateIndex
CREATE INDEX "WorkBreak_companyId_employeeId_startedAt_idx" ON "WorkBreak"("companyId", "employeeId", "startedAt");

-- CreateIndex
CREATE INDEX "WorkIdleInterval_sessionId_startedAt_idx" ON "WorkIdleInterval"("sessionId", "startedAt");

-- AddForeignKey
ALTER TABLE "WorkActivity" ADD CONSTRAINT "WorkActivity_sessionId_fkey" FOREIGN KEY ("sessionId") REFERENCES "WorkSession"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WorkBreak" ADD CONSTRAINT "WorkBreak_sessionId_fkey" FOREIGN KEY ("sessionId") REFERENCES "WorkSession"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WorkIdleInterval" ADD CONSTRAINT "WorkIdleInterval_sessionId_fkey" FOREIGN KEY ("sessionId") REFERENCES "WorkSession"("id") ON DELETE CASCADE ON UPDATE CASCADE;
