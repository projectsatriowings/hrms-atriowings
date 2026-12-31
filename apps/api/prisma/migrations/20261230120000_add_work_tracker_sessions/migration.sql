-- CreateEnum
CREATE TYPE "WorkSessionStatus" AS ENUM ('active', 'on_break', 'stopped', 'interrupted', 'completed');

-- CreateEnum
CREATE TYPE "WorkSessionStopReason" AS ENUM ('checkout', 'cutoff', 'manual', 'interrupted');

-- CreateTable
CREATE TABLE "MonitoringPolicy" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "workStart" TEXT NOT NULL DEFAULT '09:30',
    "workEnd" TEXT NOT NULL DEFAULT '18:00',
    "timezone" TEXT NOT NULL DEFAULT 'Asia/Kolkata',
    "idleThresholdMinutes" INTEGER NOT NULL DEFAULT 10,
    "cutoffGraceMinutes" INTEGER NOT NULL DEFAULT 0,
    "allowManualActivities" BOOLEAN NOT NULL DEFAULT true,
    "allowDesktopCollector" BOOLEAN NOT NULL DEFAULT false,
    "allowBrowserExtension" BOOLEAN NOT NULL DEFAULT false,
    "requireFieldPhoto" BOOLEAN NOT NULL DEFAULT true,
    "dataRetentionDays" INTEGER NOT NULL DEFAULT 90,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "MonitoringPolicy_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WorkSession" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "employeeId" TEXT NOT NULL,
    "attendanceRecordId" TEXT,
    "workDate" DATE NOT NULL,
    "status" "WorkSessionStatus" NOT NULL DEFAULT 'active',
    "startedAt" TIMESTAMP(3) NOT NULL,
    "expectedEndAt" TIMESTAMP(3) NOT NULL,
    "endedAt" TIMESTAMP(3),
    "stopReason" "WorkSessionStopReason",
    "lastHeartbeatAt" TIMESTAMP(3),
    "activeMinutes" INTEGER NOT NULL DEFAULT 0,
    "idleMinutes" INTEGER NOT NULL DEFAULT 0,
    "breakMinutes" INTEGER NOT NULL DEFAULT 0,
    "isTrackingEnabled" BOOLEAN NOT NULL DEFAULT true,
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "WorkSession_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "MonitoringPolicy_companyId_key" ON "MonitoringPolicy"("companyId");

-- CreateIndex
CREATE INDEX "WorkSession_companyId_workDate_idx" ON "WorkSession"("companyId", "workDate");

-- CreateIndex
CREATE INDEX "WorkSession_companyId_status_idx" ON "WorkSession"("companyId", "status");

-- CreateIndex
CREATE INDEX "WorkSession_attendanceRecordId_idx" ON "WorkSession"("attendanceRecordId");

-- CreateIndex
CREATE UNIQUE INDEX "WorkSession_employeeId_workDate_key" ON "WorkSession"("employeeId", "workDate");

-- AddForeignKey
ALTER TABLE "MonitoringPolicy" ADD CONSTRAINT "MonitoringPolicy_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WorkSession" ADD CONSTRAINT "WorkSession_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WorkSession" ADD CONSTRAINT "WorkSession_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "Employee"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WorkSession" ADD CONSTRAINT "WorkSession_attendanceRecordId_fkey" FOREIGN KEY ("attendanceRecordId") REFERENCES "AttendanceRecord"("id") ON DELETE SET NULL ON UPDATE CASCADE;
