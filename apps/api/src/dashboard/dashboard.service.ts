import { Injectable } from "@nestjs/common";
import { PrismaService } from "../prisma/prisma.service";
import { dateOnly, round2, todayInTz } from "../common/utils";
import { RequestUser } from "../common/decorators";

/**
 * UTC instant of HH:mm on a YYYY-MM-DD in the given IANA zone (same
 * fixed-point iteration as attendance's zonedTimeToUtc, kept local here so
 * the dashboard does not import the attendance service module).
 */
function zonedTimeToUtc(ymd: string, hm: string, tz: string): Date {
  const [Y, M, D] = ymd.split("-").map(Number);
  const [h, m] = hm.split(":").map(Number);
  const base = Date.UTC(Y, M - 1, D, h, m);
  let guess = base;
  for (let i = 0; i < 4; i++) {
    const parts = new Intl.DateTimeFormat("en-US", {
      timeZone: tz, hour12: false, year: "numeric", month: "2-digit", day: "2-digit",
      hour: "2-digit", minute: "2-digit", second: "2-digit",
    }).formatToParts(new Date(guess));
    const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "0";
    const asUtc = Date.UTC(+get("year"), +get("month") - 1, +get("day"), (+get("hour")) % 24, +get("minute"), +get("second"));
    guess = base - (asUtc - guess);
  }
  return new Date(guess);
}

/** Late from check-in time vs workStart + grace, independent of check-out. */
function isLateFromCheckIn(checkInAt: Date | null, workDate: string, workStart: string, graceMinutes: number, tz: string): boolean {
  if (!checkInAt) return false;
  const deadline = zonedTimeToUtc(workDate, workStart, tz).getTime() + graceMinutes * 60000;
  return checkInAt.getTime() > deadline;
}

export interface DashboardException {
  kind: string;
  label: string;
  count: number;
  link: string;
}

@Injectable()
export class DashboardService {
  constructor(private prisma: PrismaService) {}

  async get(user: RequestUser) {
    const company = await this.prisma.company.findUnique({ where: { id: user.companyId } });
    const tz = company?.timezone ?? "Asia/Kolkata";
    const today = todayInTz(tz);
    const companyId = user.companyId;
    const isHr = user.role === "hr" || user.role === "md";

    if (!isHr) {
      // Employee personal dashboard — never return company-wide headcount,
      // attendance, leave inbox, payroll totals, invoices, or audit logs.
      const policy = await this.prisma.attendancePolicy.findFirst({ where: { companyId, isDefault: true } });
      const weeklyOff = (policy?.weeklyOffs ?? [0]).includes(new Date(`${today}T00:00:00Z`).getUTCDay());
      const year = Number(today.slice(0, 4));

      let myToday: { status: string; checkInAt: Date | null; checkOutAt: Date | null } | null = null;
      let myPendingLeaves = 0;
      let myLeaveBalance = 0;
      const myExceptions: DashboardException[] = [];
      const myNotifications: Array<{
        id: string;
        kind: "wfh" | "leave" | "payslip";
        title: string;
        detail?: string;
        status: string;
        link: string;
        at: Date;
      }> = [];

      if (user.employeeId) {
        const [todayRec, pendingCount, ledgerAgg, openPast, wfhRows, leaveRows, payslipRows] = await Promise.all([
          this.prisma.attendanceRecord.findFirst({
            where: { companyId, employeeId: user.employeeId, workDate: dateOnly(today) },
            select: { status: true, checkInAt: true, checkOutAt: true },
          }),
          this.prisma.leaveRequest.count({
            where: { companyId, employeeId: user.employeeId, status: "pending" },
          }),
          this.prisma.leaveLedger.aggregate({
            where: { companyId, employeeId: user.employeeId, year },
            _sum: { deltaDays: true },
          }),
          this.prisma.attendanceRecord.count({
            where: {
              companyId,
              employeeId: user.employeeId,
              workDate: { lt: dateOnly(today) },
              checkInAt: { not: null },
              checkOutAt: null,
            },
          }),
          this.prisma.wfhRequest.findMany({
            where: { companyId, employeeId: user.employeeId },
            orderBy: { createdAt: "desc" },
            take: 5,
            select: { id: true, date: true, status: true, reason: true, decidedAt: true, createdAt: true },
          }),
          this.prisma.leaveRequest.findMany({
            where: { companyId, employeeId: user.employeeId },
            include: { leaveType: { select: { name: true } } },
            orderBy: { updatedAt: "desc" },
            take: 5,
          }),
          this.prisma.payrollRecord.findMany({
            where: { employeeId: user.employeeId, period: { companyId, status: "finalized" } },
            select: { id: true, period: { select: { year: true, month: true, lockedAt: true, updatedAt: true } } },
            orderBy: [{ period: { year: "desc" } }, { period: { month: "desc" } }],
            take: 3,
          }),
        ]);
        myToday = todayRec;
        myPendingLeaves = pendingCount;
        myLeaveBalance = round2(Number(ledgerAgg._sum.deltaDays ?? 0));
        if (openPast > 0) {
          myExceptions.push({
            kind: "missing_checkout",
            label: `${openPast} missing check-out${openPast > 1 ? "s" : ""} on your attendance`,
            count: openPast,
            link: "/attendance",
          });
        }

        const fmtYmd = (d: Date) => d.toISOString().slice(0, 10);
        for (const w of wfhRows) {
          const dStr = fmtYmd(w.date);
          myNotifications.push({
            id: `wfh-${w.id}`,
            kind: "wfh",
            title:
              w.status === "approved"
                ? `Work from home approved (${dStr})`
                : w.status === "rejected"
                  ? `Work from home rejected (${dStr})`
                  : `Work from home pending (${dStr})`,
            detail: w.reason ?? undefined,
            status: w.status,
            link: "/attendance",
            at: w.decidedAt ?? w.createdAt,
          });
        }
        for (const l of leaveRows) {
          const from = fmtYmd(l.fromDate);
          const to = fmtYmd(l.toDate);
          const range = from === to ? from : `${from} → ${to}`;
          myNotifications.push({
            id: `leave-${l.id}`,
            kind: "leave",
            title:
              l.status === "approved"
                ? `${l.leaveType.name} approved (${range})`
                : l.status === "rejected"
                  ? `${l.leaveType.name} rejected (${range})`
                  : `${l.leaveType.name} pending (${range})`,
            detail: l.reviewerComment ?? undefined,
            status: l.status,
            link: "/leave/my",
            at: l.updatedAt,
          });
        }
        for (const p of payslipRows) {
          const ym = `${p.period.year}-${String(p.period.month).padStart(2, "0")}`;
          myNotifications.push({
            id: `payslip-${p.id}`,
            kind: "payslip",
            title: `Payslip ready (${ym})`,
            status: "finalized",
            link: "/payroll/payslips",
            at: p.period.lockedAt ?? p.period.updatedAt,
          });
        }
        myNotifications.sort((a, b) => b.at.getTime() - a.at.getTime());
      }

      return {
        headcount: null,
        today: null,
        pendingLeaves: myPendingLeaves,
        exceptions: myExceptions,
        payroll: null,
        outstandingInvoices: null,
        recentActivity: [],
        my: {
          today: myToday,
          weeklyOff,
          leaveBalance: myLeaveBalance,
          pendingLeaves: myPendingLeaves,
          notifications: myNotifications.slice(0, 8),
        },
        serverTime: new Date().toISOString(),
        timezone: tz,
      };
    }

    const [activeCount, onNoticeCount] = await Promise.all([
      this.prisma.employee.count({ where: { companyId, employmentStatus: "active" } }),
      this.prisma.employee.count({ where: { companyId, employmentStatus: "on_notice" } }),
    ]);

    // Today's attendance snapshot (matches AttendanceService.daily() semantics)
    const [activeEmployees, dayRecords, approvedLeavesToday, holidayToday, policy] = await Promise.all([
      this.prisma.employee.findMany({
        where: { companyId, employmentStatus: "active" },
        select: { id: true },
      }),
      this.prisma.attendanceRecord.findMany({
        where: { companyId, workDate: dateOnly(today) },
        select: { status: true, lateMinutes: true, checkInAt: true, checkOutAt: true, employeeId: true },
      }),
      this.prisma.leaveRequest.findMany({
        where: { companyId, status: "approved", fromDate: { lte: dateOnly(today) }, toDate: { gte: dateOnly(today) } },
        select: { employeeId: true },
      }),
      this.prisma.holiday.findFirst({
        where: { companyId, date: dateOnly(today) },
        select: { id: true },
      }),
      this.prisma.attendancePolicy.findFirst({ where: { companyId, isDefault: true } }),
    ]);
    // Verified bug: lateMinutes is only written at check-out (attendance
    // computeDerived runs on checkout), so the old `lateMinutes > 0` filter
    // missed every employee who had checked in late but not yet checked out.
    // Derive lateness from checkInAt vs workStart + grace instead, falling
    // back to the stored lateMinutes when there is no check-in time.
    const workStart = policy?.workStart ?? "09:30";
    const graceMinutes = policy?.graceMinutes ?? 10;
    const weeklyOff = (policy?.weeklyOffs ?? [0]).includes(new Date(`${today}T00:00:00Z`).getUTCDay());
    const isHoliday = Boolean(holidayToday);
    const recordByEmp = new Map(dayRecords.map((r) => [r.employeeId, r]));
    const leaveEmpSet = new Set(approvedLeavesToday.map((l) => l.employeeId));

    let presentCount = 0;
    let halfDayCount = 0;
    let absentCount = 0;
    let onLeaveCount = 0;
    for (const emp of activeEmployees) {
      const rec = recordByEmp.get(emp.id);
      if (rec) {
        if (rec.status === "present") presentCount++;
        else if (rec.status === "half_day") halfDayCount++;
        else if (rec.status === "absent") absentCount++;
        else if (rec.status === "on_leave") onLeaveCount++;
      } else if (!isHoliday && !weeklyOff) {
        if (leaveEmpSet.has(emp.id)) onLeaveCount++;
        else absentCount++;
      }
    }

    const todayStats = {
      present: presentCount,
      halfDay: halfDayCount,
      absent: absentCount,
      onLeave: onLeaveCount,
      late: dayRecords.filter((r) =>
        r.checkInAt
          ? isLateFromCheckIn(r.checkInAt, today, workStart, graceMinutes, tz)
          : r.lateMinutes > 0,
      ).length,
      missingCheckout: dayRecords.filter((r) => !r.checkOutAt).length,
      weeklyOff,
    };

    const pendingLeaves = await this.prisma.leaveRequest.count({
      where: { companyId, status: "pending" },
    });

    // Exceptions needing attention
    const exceptions: DashboardException[] = [];
    if (todayStats.missingCheckout > 0) {
      exceptions.push({ kind: "missing_checkout", label: `${todayStats.missingCheckout} missing check-out${todayStats.missingCheckout > 1 ? "s" : ""}`, count: todayStats.missingCheckout, link: "/attendance?filter=missing_checkout" });
    }
    if (pendingLeaves > 0) {
      exceptions.push({ kind: "pending_leaves", label: `${pendingLeaves} leave request${pendingLeaves > 1 ? "s" : ""} awaiting decision`, count: pendingLeaves, link: "/leave/approvals" });
    }
    if (isHr) {
      const incomplete = await this.prisma.employee.count({ where: { companyId, employmentStatus: "active", departmentId: null } });
      if (incomplete > 0) exceptions.push({ kind: "incomplete_records", label: `${incomplete} employee record${incomplete > 1 ? "s" : ""} missing department`, count: incomplete, link: "/employees" });
      const payrollPending = await this.prisma.payrollPeriod.count({ where: { companyId, status: { in: ["draft", "in_review"] } } });
      if (payrollPending > 0) exceptions.push({ kind: "payroll_pending", label: `${payrollPending} payroll period${payrollPending > 1 ? "s" : ""} awaiting review/approval`, count: payrollPending, link: "/payroll" });
      const overdueInvoices = await this.prisma.invoice.count({ where: { companyId, status: { in: ["issued", "partially_paid"] }, dueDate: { lt: dateOnly(today) } } });
      if (overdueInvoices > 0) exceptions.push({ kind: "overdue_invoices", label: `${overdueInvoices} overdue invoice${overdueInvoices > 1 ? "s" : ""}`, count: overdueInvoices, link: "/billing?status=overdue" });
    }

    // Current payroll period: headline the latest finalized run (or current/past
    // run if none finalized), and surface any pending draft/review run separately.
    const [curY, curM] = today.split("-").map(Number);
    const maxY = curM === 12 ? curY + 1 : curY;
    const maxM = curM === 12 ? 1 : curM + 1;
    const [finalizedPeriod, pendingPeriod] = await Promise.all([
      this.prisma.payrollPeriod.findFirst({
        where: { companyId, status: "finalized" },
        orderBy: [{ year: "desc" }, { month: "desc" }],
        include: { records: { select: { netPay: true } } },
      }),
      this.prisma.payrollPeriod.findFirst({
        where: {
          companyId,
          status: { in: ["draft", "in_review", "approved"] },
          OR: [{ year: { lt: maxY } }, { year: maxY, month: { lte: maxM } }],
        },
        orderBy: [{ year: "desc" }, { month: "desc" }],
        include: { records: { select: { netPay: true } } },
      }),
    ]);
    const headline = finalizedPeriod ?? pendingPeriod;
    const payroll = headline
      ? {
          year: headline.year, month: headline.month, status: headline.status,
          headcount: headline.records.length,
          total: round2(headline.records.reduce((s, r) => s + Number(r.netPay), 0)),
        }
      : null;
    const pendingPayroll =
      finalizedPeriod && pendingPeriod && pendingPeriod.id !== finalizedPeriod.id
        ? {
            year: pendingPeriod.year,
            month: pendingPeriod.month,
            status: pendingPeriod.status,
            headcount: pendingPeriod.records.length,
          }
        : null;

    // Outstanding invoices (hr/md)
    let outstanding: { count: number; total: number } | null = null;
    if (isHr) {
      const invoices = await this.prisma.invoice.findMany({ where: { companyId, status: { in: ["issued", "partially_paid"] } }, select: { total: true, amountPaid: true } });
      const open = invoices.filter((i) => Number(i.total) - Number(i.amountPaid) > 0.01);
      outstanding = { count: open.length, total: round2(open.reduce((s, i) => s + (Number(i.total) - Number(i.amountPaid)), 0)) };
    }

    // Recent activity (hr/md only — employees must not see application audit logs)
    const activity = isHr
      ? await this.prisma.auditLog.findMany({
          where: { companyId },
          orderBy: { createdAt: "desc" },
          take: 10,
          select: { action: true, entityType: true, createdAt: true },
        })
      : [];

    return {
      headcount: { active: activeCount, onNotice: onNoticeCount },
      today: todayStats,
      pendingLeaves,
      exceptions,
      payroll,
      pendingPayroll,
      outstandingInvoices: outstanding,
      recentActivity: activity.map((a) => ({ action: a.action, entityType: a.entityType, at: a.createdAt })),
      serverTime: new Date().toISOString(),
      timezone: tz,
    };
  }
}
