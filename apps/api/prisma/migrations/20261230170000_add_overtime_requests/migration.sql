-- CreateEnum
CREATE TYPE "OvertimeType" AS ENUM ('pre_approved', 'employee_initiated', 'unplanned_client');

-- CreateEnum
CREATE TYPE "OvertimeStatus" AS ENUM ('pending', 'approved', 'rejected');

-- CreateTable
CREATE TABLE "OvertimeRequest" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "employeeId" TEXT NOT NULL,
    "workDate" DATE NOT NULL,
    "startedAt" TIMESTAMP(3) NOT NULL,
    "endedAt" TIMESTAMP(3) NOT NULL,
    "durationMinutes" INTEGER NOT NULL,
    "type" "OvertimeType" NOT NULL DEFAULT 'employee_initiated',
    "reason" TEXT NOT NULL,
    "taskId" TEXT,
    "customerId" TEXT,
    "projectName" TEXT,
    "status" "OvertimeStatus" NOT NULL DEFAULT 'pending',
    "payableApproved" BOOLEAN NOT NULL DEFAULT false,
    "decidedById" TEXT,
    "decidedAt" TIMESTAMP(3),
    "decisionNote" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "OvertimeRequest_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "OvertimeRequest_companyId_workDate_idx" ON "OvertimeRequest"("companyId", "workDate");

-- CreateIndex
CREATE INDEX "OvertimeRequest_companyId_status_idx" ON "OvertimeRequest"("companyId", "status");

-- CreateIndex
CREATE INDEX "OvertimeRequest_companyId_employeeId_workDate_idx" ON "OvertimeRequest"("companyId", "employeeId", "workDate");

-- AddForeignKey
ALTER TABLE "OvertimeRequest" ADD CONSTRAINT "OvertimeRequest_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OvertimeRequest" ADD CONSTRAINT "OvertimeRequest_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "Employee"("id") ON DELETE CASCADE ON UPDATE CASCADE;
