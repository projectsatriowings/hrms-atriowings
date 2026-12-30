import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from "@nestjs/common";
import { Cron } from "@nestjs/schedule";
import { PrismaService } from "../prisma/prisma.service";
import { AuditService } from "../common/audit.service";
import { RequestUser } from "../common/decorators";
import { dateOnly, minutesBetween, pageParams, pageResult, todayInTz, ymdOf } from "../common/utils";
import { zonedTimeToUtc } from "../attendance/attendance.service";
import {
  WORK_ACTIVITY_LABELS,
  WORK_BREAK_LABELS,
  type ClassifyIdleInput,
  type CreateWorkActivityInput,
  type MonitoringPolicyInput,
  type StartBreakInput,
  type UpdateWorkActivityInput,
  type WorkSessionHeartbeatInput,
  type WorkSessionHistoryQuery,
  type WorkSessionStartInput,
  type WorkSessionStopInput,
} from "@hrms/shared";

export interface TimelineEvent {
  timestamp: string;
  label: string;
  kind: "checkin" | "tracking_start" | "tracking_stop" | "checkout" | "interrupted" | "activity" | "break";
  detail?: string;
  isManual?: boolean;
}

@Injectable()
export class WorkTrackerService {
  constructor(private prisma: PrismaService, private audit: AuditService) {}

  private async companyOf(companyId: string) {
    const company = await this.prisma.company.findUnique({ where: { id: companyId } });
    if (!company) throw new NotFoundException({ code: "not_found", message: "Company not found" });
    return company;
  }

  private async employeeOf(user: RequestUser) {
    if (!user.employeeId) {
      throw new BadRequestException({ code: "no_employee", message: "Your login is not linked to an employee record" });
    }
    const emp = await this.prisma.employee.findFirst({
      where: { id: user.employeeId, companyId: user.companyId },
    });
    if (!emp) {
      throw new BadRequestException({ code: "no_employee", message: "Your login is not linked to an employee record" });
    }
    return emp;
  }

  /** Returns the company's MonitoringPolicy, provisioning defaults on first access. */
  async getOrCreatePolicy(companyId: string, fallbackTimezone = "Asia/Kolkata") {
    const existing = await this.prisma.monitoringPolicy.findUnique({ where: { companyId } });
    if (existing) return existing;
    return this.prisma.monitoringPolicy.create({
      data: {
        companyId,
        timezone: fallbackTimezone || "Asia/Kolkata",
      },
    });
  }

  async getPolicy(user: RequestUser) {
    const company = await this.companyOf(user.companyId);
    return this.getOrCreatePolicy(company.id, company.timezone);
  }

  async updatePolicy(user: RequestUser, dto: MonitoringPolicyInput) {
    const company = await this.companyOf(user.companyId);
    const before = await this.getOrCreatePolicy(company.id, company.timezone);
    const updated = await this.prisma.monitoringPolicy.update({
      where: { companyId: company.id },
      data: {
        enabled: dto.enabled,
        workStart: dto.workStart,
        workEnd: dto.workEnd,
        timezone: dto.timezone,
        idleThresholdMinutes: dto.idleThresholdMinutes,
        cutoffGraceMinutes: dto.cutoffGraceMinutes,
        allowManualActivities: dto.allowManualActivities,
        allowDesktopCollector: dto.allowDesktopCollector,
        allowBrowserExtension: dto.allowBrowserExtension,
        requireFieldPhoto: dto.requireFieldPhoto,
        dataRetentionDays: dto.dataRetentionDays,
      },
    });
    await this.audit.log({
      companyId: company.id,
      actorId: user.userId,
      action: "work_tracker.policy_updated",
      entityType: "MonitoringPolicy",
      entityId: updated.id,
      before,
      after: updated,
    });
    return updated;
  }

  private computeExpectedEnd(workDateYmd: string, workEnd: string, tz: string, graceMinutes: number): Date {
    const baseEnd = zonedTimeToUtc(workDateYmd, workEnd, tz);
    return new Date(baseEnd.getTime() + graceMinutes * 60_000);
  }

  /** Called automatically when an employee checks in via AttendanceService. */
  async startSessionForCheckIn(
    companyId: string,
    employeeId: string,
    attendanceRecordId: string,
    workDateYmd: string,
    checkInAt: Date,
  ) {
    const company = await this.companyOf(companyId);
    const policy = await this.getOrCreatePolicy(companyId, company.timezone);
    if (!policy.enabled) return null;

    const tz = policy.timezone || company.timezone || "Asia/Kolkata";
    const expectedEndAt = this.computeExpectedEnd(workDateYmd, policy.workEnd, tz, policy.cutoffGraceMinutes);
    if (checkInAt >= expectedEndAt) {
      return null;
    }

    const workDate = dateOnly(workDateYmd);
    const existing = await this.prisma.workSession.findUnique({
      where: { employeeId_workDate: { employeeId, workDate } },
    });
    if (existing) return existing;

    return this.prisma.workSession.create({
      data: {
        companyId,
        employeeId,
        attendanceRecordId,
        workDate,
        status: "active",
        startedAt: checkInAt,
        expectedEndAt,
        lastHeartbeatAt: checkInAt,
        isTrackingEnabled: true,
      },
    });
  }

  /** Closes any open activities and breaks when a session ends. */
  private async closeOpenIntervals(sessionId: string, endAt: Date) {
    const [openActivities, openBreaks] = await Promise.all([
      this.prisma.workActivity.findMany({ where: { sessionId, endedAt: null } }),
      this.prisma.workBreak.findMany({ where: { sessionId, endedAt: null } }),
    ]);
    let addedBreakMinutes = 0;
    await Promise.all([
      ...openActivities.map((a) =>
        this.prisma.workActivity.update({
          where: { id: a.id },
          data: { endedAt: endAt, durationMinutes: minutesBetween(a.startedAt, endAt) },
        }),
      ),
      ...openBreaks.map((b) => {
        const mins = minutesBetween(b.startedAt, endAt);
        addedBreakMinutes += mins;
        return this.prisma.workBreak.update({
          where: { id: b.id },
          data: { endedAt: endAt, durationMinutes: mins },
        });
      }),
    ]);
    if (addedBreakMinutes > 0) {
      await this.prisma.workSession.update({
        where: { id: sessionId },
        data: { breakMinutes: { increment: addedBreakMinutes } },
      });
    }
  }

  /** Called automatically when an employee checks out via AttendanceService. */
  async stopSessionForCheckOut(companyId: string, employeeId: string, workDateYmd: string, checkOutAt: Date) {
    const workDate = dateOnly(workDateYmd);
    const session = await this.prisma.workSession.findUnique({
      where: { employeeId_workDate: { employeeId, workDate } },
    });
    if (!session || session.endedAt) return session;

    await this.closeOpenIntervals(session.id, checkOutAt);
    return this.prisma.workSession.update({
      where: { id: session.id },
      data: {
        status: "completed",
        stopReason: "checkout",
        endedAt: checkOutAt,
        isTrackingEnabled: false,
      },
    });
  }

  async startSession(user: RequestUser, dto: WorkSessionStartInput = {}) {
    const company = await this.companyOf(user.companyId);
    const employee = await this.employeeOf(user);
    const policy = await this.getOrCreatePolicy(company.id, company.timezone);
    if (!policy.enabled) {
      throw new ForbiddenException({ code: "monitoring_disabled", message: "Work tracking is disabled by company policy" });
    }

    const tz = policy.timezone || company.timezone || "Asia/Kolkata";
    const today = todayInTz(tz);
    const workDate = dateOnly(today);

    const attendance = await this.prisma.attendanceRecord.findUnique({
      where: { employeeId_workDate: { employeeId: employee.id, workDate } },
    });
    if (!attendance || !attendance.checkInAt) {
      throw new ConflictException({ code: "not_checked_in", message: "Check in first to start a work session" });
    }
    if (attendance.checkOutAt) {
      throw new ConflictException({ code: "already_checked_out", message: "Cannot start tracking after check-out" });
    }

    const now = new Date();
    const expectedEndAt = this.computeExpectedEnd(today, policy.workEnd, tz, policy.cutoffGraceMinutes);
    if (now >= expectedEndAt) {
      throw new ConflictException({ code: "past_cutoff", message: "Today's scheduled work window has ended" });
    }

    const existing = await this.prisma.workSession.findUnique({
      where: { employeeId_workDate: { employeeId: employee.id, workDate } },
    });
    if (existing) {
      if (existing.status === "active" || existing.status === "on_break") {
        throw new ConflictException({ code: "session_already_active", message: "A work session is already active today" });
      }
      if (existing.stopReason === "checkout" || existing.stopReason === "cutoff") {
        throw new ConflictException({ code: "session_closed", message: "Today's work session is closed" });
      }
      return this.prisma.workSession.update({
        where: { id: existing.id },
        data: {
          status: "active",
          endedAt: null,
          stopReason: null,
          isTrackingEnabled: true,
          lastHeartbeatAt: now,
          notes: dto.notes ?? existing.notes,
        },
      });
    }

    return this.prisma.workSession.create({
      data: {
        companyId: company.id,
        employeeId: employee.id,
        attendanceRecordId: attendance.id,
        workDate,
        status: "active",
        startedAt: now,
        expectedEndAt,
        lastHeartbeatAt: now,
        isTrackingEnabled: true,
        notes: dto.notes,
      },
    });
  }

  async stopSession(user: RequestUser, dto: WorkSessionStopInput = { reason: "manual" }) {
    const company = await this.companyOf(user.companyId);
    const employee = await this.employeeOf(user);
    const policy = await this.getOrCreatePolicy(company.id, company.timezone);
    const tz = policy.timezone || company.timezone || "Asia/Kolkata";
    const today = todayInTz(tz);
    const workDate = dateOnly(today);

    const session = await this.prisma.workSession.findUnique({
      where: { employeeId_workDate: { employeeId: employee.id, workDate } },
    });
    if (!session) {
      throw new NotFoundException({ code: "no_session", message: "No work session found for today" });
    }
    if (session.endedAt && !session.isTrackingEnabled) {
      throw new ConflictException({ code: "already_stopped", message: "Work session is already stopped" });
    }

    const now = new Date();
    const reason = dto.reason === "interrupted" ? "interrupted" : "manual";
    const status = reason === "interrupted" ? "interrupted" : "stopped";

    return this.prisma.workSession.update({
      where: { id: session.id },
      data: {
        status,
        stopReason: reason,
        endedAt: now,
        isTrackingEnabled: false,
        notes: dto.notes ?? session.notes,
      },
    });
  }

  async heartbeat(user: RequestUser, dto: WorkSessionHeartbeatInput) {
    const company = await this.companyOf(user.companyId);
    const employee = await this.employeeOf(user);
    const policy = await this.getOrCreatePolicy(company.id, company.timezone);
    const tz = policy.timezone || company.timezone || "Asia/Kolkata";
    const today = todayInTz(tz);
    const workDate = dateOnly(today);

    const session = await this.prisma.workSession.findUnique({
      where: { employeeId_workDate: { employeeId: employee.id, workDate } },
    });
    if (!session || !session.isTrackingEnabled || session.endedAt) {
      throw new ConflictException({ code: "tracking_inactive", message: "No active work session" });
    }

    const now = new Date();
    if (now >= session.expectedEndAt) {
      await this.prisma.workSession.update({
        where: { id: session.id },
        data: {
          status: "stopped",
          stopReason: "cutoff",
          endedAt: session.expectedEndAt,
          isTrackingEnabled: false,
        },
      });
      throw new ConflictException({ code: "session_cutoff", message: "Work session stopped at scheduled cutoff" });
    }

    return this.prisma.workSession.update({
      where: { id: session.id },
      data: {
        lastHeartbeatAt: now,
        activeMinutes: { increment: dto.activeDeltaMinutes },
        idleMinutes: { increment: dto.idleDeltaMinutes },
      },
    });
  }

  /** Stops any active/on_break sessions whose scheduled cutoff has passed. */
  @Cron("0 * * * * *")
  async autoStopAtCutoff() {
    const now = new Date();
    const expired = await this.prisma.workSession.findMany({
      where: {
        status: { in: ["active", "on_break"] },
        expectedEndAt: { lte: now },
      },
      select: { id: true, expectedEndAt: true },
    });
    if (expired.length === 0) return { stopped: 0 };

    await Promise.all(
      expired.map(async (s) => {
        await this.closeOpenIntervals(s.id, s.expectedEndAt);
        return this.prisma.workSession.update({
          where: { id: s.id },
          data: {
            status: "stopped",
            stopReason: "cutoff",
            endedAt: s.expectedEndAt,
            isTrackingEnabled: false,
          },
        });
      }),
    );
    return { stopped: expired.length };
  }

  async currentSession(user: RequestUser) {
    const company = await this.companyOf(user.companyId);
    const employee = await this.employeeOf(user);
    const policy = await this.getOrCreatePolicy(company.id, company.timezone);
    const tz = policy.timezone || company.timezone || "Asia/Kolkata";
    const today = todayInTz(tz);
    const workDate = dateOnly(today);

    const [attendance, rawSession] = await Promise.all([
      this.prisma.attendanceRecord.findUnique({
        where: { employeeId_workDate: { employeeId: employee.id, workDate } },
        select: {
          id: true,
          workDate: true,
          checkInAt: true,
          checkOutAt: true,
          status: true,
          wfh: true,
          locationVerified: true,
        },
      }),
      this.prisma.workSession.findUnique({
        where: { employeeId_workDate: { employeeId: employee.id, workDate } },
      }),
    ]);

    let session = rawSession;
    const now = new Date();
    if (session && (session.status === "active" || session.status === "on_break") && now >= session.expectedEndAt) {
      session = await this.prisma.workSession.update({
        where: { id: session.id },
        data: {
          status: "stopped",
          stopReason: "cutoff",
          endedAt: session.expectedEndAt,
          isTrackingEnabled: false,
        },
      });
    }

    const expectedEndAt =
      session?.expectedEndAt ?? this.computeExpectedEnd(today, policy.workEnd, tz, policy.cutoffGraceMinutes);

    const elapsedMinutes = session
      ? minutesBetween(session.startedAt, session.endedAt ?? (now < expectedEndAt ? now : expectedEndAt))
      : 0;

    const [activities, breaks, idleIntervals] = session
      ? await Promise.all([
          this.prisma.workActivity.findMany({
            where: { sessionId: session.id },
            orderBy: { startedAt: "asc" },
          }),
          this.prisma.workBreak.findMany({
            where: { sessionId: session.id },
            orderBy: { startedAt: "asc" },
          }),
          this.prisma.workIdleInterval.findMany({
            where: { sessionId: session.id },
            orderBy: { startedAt: "asc" },
          }),
        ])
      : [[], [], []];

    const timeline: TimelineEvent[] = [];
    if (attendance?.checkInAt) {
      timeline.push({
        timestamp: attendance.checkInAt.toISOString(),
        label: "Checked in",
        kind: "checkin",
      });
    }
    if (session) {
      timeline.push({
        timestamp: session.startedAt.toISOString(),
        label: "Work tracking started",
        kind: "tracking_start",
      });
      for (const act of activities) {
        const catLabel = WORK_ACTIVITY_LABELS[act.category] ?? act.category;
        timeline.push({
          timestamp: act.startedAt.toISOString(),
          label: `${catLabel}: ${act.description}`,
          kind: "activity",
          detail: act.endedAt ? `${act.durationMinutes}m` : "In progress",
          isManual: act.isManualSubmission,
        });
      }
      for (const brk of breaks) {
        const brkLabel = WORK_BREAK_LABELS[brk.category] ?? brk.category;
        timeline.push({
          timestamp: brk.startedAt.toISOString(),
          label: brkLabel,
          kind: "break",
          detail: brk.endedAt ? `${brk.durationMinutes}m` : "On break",
        });
      }
      if (session.endedAt) {
        const stopLabel =
          session.stopReason === "cutoff"
            ? "Tracking stopped (scheduled cutoff)"
            : session.stopReason === "checkout"
              ? "Tracking stopped (checked out)"
              : session.stopReason === "interrupted"
                ? "Work session interrupted"
                : "Tracking stopped";
        timeline.push({
          timestamp: session.endedAt.toISOString(),
          label: stopLabel,
          kind: session.stopReason === "interrupted" ? "interrupted" : "tracking_stop",
        });
      }
    }
    if (attendance?.checkOutAt) {
      timeline.push({
        timestamp: attendance.checkOutAt.toISOString(),
        label: "Checked out",
        kind: "checkout",
      });
    }
    timeline.sort((a, b) => new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime());

    return {
      today,
      timezone: tz,
      serverTime: now.toISOString(),
      expectedCheckoutAt: expectedEndAt.toISOString(),
      policy,
      attendance,
      session,
      activities,
      breaks,
      idleIntervals,
      elapsedMinutes,
      timeline,
    };
  }

  async sessionHistory(user: RequestUser, query: WorkSessionHistoryQuery) {
    const employee = await this.employeeOf(user);
    const { skip, take, page, pageSize } = pageParams(query.page, query.pageSize);
    const where: {
      companyId: string;
      employeeId: string;
      workDate?: { gte?: Date; lte?: Date };
    } = {
      companyId: user.companyId,
      employeeId: employee.id,
    };
    if (query.from || query.to) {
      where.workDate = {
        ...(query.from ? { gte: dateOnly(query.from) } : {}),
        ...(query.to ? { lte: dateOnly(query.to) } : {}),
      };
    }

    const [rows, total] = await Promise.all([
      this.prisma.workSession.findMany({
        where,
        orderBy: { workDate: "desc" },
        skip,
        take,
      }),
      this.prisma.workSession.count({ where }),
    ]);

    return pageResult(
      rows.map((r) => ({
        ...r,
        workDate: ymdOf(r.workDate),
      })),
      total,
      page,
      pageSize,
    );
  }

  // ── Phase 2: Manual Work Activities, Breaks & Idle Classification ──

  private async getTodaySessionOrThrow(user: RequestUser) {
    const company = await this.companyOf(user.companyId);
    const employee = await this.employeeOf(user);
    const policy = await this.getOrCreatePolicy(company.id, company.timezone);
    const tz = policy.timezone || company.timezone || "Asia/Kolkata";
    const today = todayInTz(tz);
    const workDate = dateOnly(today);
    const session = await this.prisma.workSession.findUnique({
      where: { employeeId_workDate: { employeeId: employee.id, workDate } },
    });
    if (!session) {
      throw new NotFoundException({ code: "no_session", message: "No work session found for today" });
    }
    return { company, employee, policy, session };
  }

  async createActivity(user: RequestUser, dto: CreateWorkActivityInput) {
    const { policy, session } = await this.getTodaySessionOrThrow(user);
    if (!policy.allowManualActivities) {
      throw new ForbiddenException({ code: "manual_activities_disabled", message: "Manual work activity logging is disabled" });
    }

    const now = new Date();
    if (session.endedAt || !session.isTrackingEnabled || now >= session.expectedEndAt) {
      throw new ConflictException({ code: "session_closed", message: "Cannot add activities after checkout or scheduled cutoff" });
    }

    const existing = await this.prisma.workActivity.findMany({
      where: { sessionId: session.id },
      orderBy: { startedAt: "asc" },
    });

    if (dto.mode === "live") {
      const open = existing.find((a) => !a.endedAt);
      if (open) {
        throw new ConflictException({ code: "overlapping_activity", message: "End your current activity before starting another" });
      }
      return this.prisma.workActivity.create({
        data: {
          companyId: user.companyId,
          employeeId: session.employeeId,
          sessionId: session.id,
          source: "manual",
          category: dto.category,
          description: dto.description,
          notes: dto.notes,
          taskId: dto.taskId,
          customerId: dto.customerId,
          projectName: dto.projectName,
          startedAt: now,
          endedAt: null,
          durationMinutes: 0,
          isManualSubmission: false,
        },
      });
    }

    // Manual missed-activity submission
    if (!dto.startedAt) {
      throw new BadRequestException({ code: "missing_start_time", message: "Start time is required for manual activity entry" });
    }
    const start = new Date(dto.startedAt);
    let end: Date;
    if (dto.endedAt) {
      end = new Date(dto.endedAt);
    } else if (dto.durationMinutes) {
      end = new Date(start.getTime() + dto.durationMinutes * 60_000);
    } else {
      throw new BadRequestException({ code: "missing_end_or_duration", message: "Provide an end time or duration" });
    }

    if (end <= start) {
      throw new BadRequestException({ code: "invalid_time_range", message: "End time must be after start time" });
    }
    if (start < session.startedAt || end > session.expectedEndAt) {
      throw new BadRequestException({
        code: "outside_session_window",
        message: "Activity time must fall within today's permitted work session window",
      });
    }

    const overlaps = existing.some((a) => {
      const aEnd = a.endedAt ?? now;
      return a.startedAt < end && aEnd > start;
    });
    if (overlaps) {
      throw new ConflictException({ code: "overlapping_activity", message: "This time range overlaps with an existing activity" });
    }

    return this.prisma.workActivity.create({
      data: {
        companyId: user.companyId,
        employeeId: session.employeeId,
        sessionId: session.id,
        source: "manual",
        category: dto.category,
        description: dto.description,
        notes: dto.notes,
        taskId: dto.taskId,
        customerId: dto.customerId,
        projectName: dto.projectName,
        startedAt: start,
        endedAt: end,
        durationMinutes: minutesBetween(start, end),
        isManualSubmission: true,
      },
    });
  }

  async endActivity(user: RequestUser, id: string) {
    const employee = await this.employeeOf(user);
    const activity = await this.prisma.workActivity.findFirst({
      where: { id, companyId: user.companyId, employeeId: employee.id },
      include: { session: true },
    });
    if (!activity) {
      throw new NotFoundException({ code: "not_found", message: "Work activity not found" });
    }
    if (activity.endedAt) {
      throw new ConflictException({ code: "already_ended", message: "Work activity has already ended" });
    }
    const now = new Date();
    const endAt = now > activity.session.expectedEndAt ? activity.session.expectedEndAt : now;
    return this.prisma.workActivity.update({
      where: { id: activity.id },
      data: {
        endedAt: endAt,
        durationMinutes: minutesBetween(activity.startedAt, endAt),
      },
    });
  }

  async updateActivity(user: RequestUser, id: string, dto: UpdateWorkActivityInput) {
    const employee = await this.employeeOf(user);
    const activity = await this.prisma.workActivity.findFirst({
      where: { id, companyId: user.companyId, employeeId: employee.id },
    });
    if (!activity) {
      throw new NotFoundException({ code: "not_found", message: "Work activity not found" });
    }
    return this.prisma.workActivity.update({
      where: { id: activity.id },
      data: {
        ...(dto.category !== undefined ? { category: dto.category } : {}),
        ...(dto.description !== undefined ? { description: dto.description } : {}),
        ...(dto.notes !== undefined ? { notes: dto.notes } : {}),
        ...(dto.projectName !== undefined ? { projectName: dto.projectName } : {}),
      },
    });
  }

  async listActivities(user: RequestUser) {
    const { session } = await this.getTodaySessionOrThrow(user);
    return this.prisma.workActivity.findMany({
      where: { sessionId: session.id },
      orderBy: { startedAt: "asc" },
    });
  }

  async startBreak(user: RequestUser, dto: StartBreakInput) {
    const { session } = await this.getTodaySessionOrThrow(user);
    const now = new Date();
    if (session.endedAt || !session.isTrackingEnabled || now >= session.expectedEndAt) {
      throw new ConflictException({ code: "session_closed", message: "Cannot start a break after checkout or cutoff" });
    }
    if (session.status === "on_break") {
      throw new ConflictException({ code: "already_on_break", message: "A break is already in progress" });
    }
    const openBreak = await this.prisma.workBreak.findFirst({
      where: { sessionId: session.id, endedAt: null },
    });
    if (openBreak) {
      throw new ConflictException({ code: "already_on_break", message: "A break is already in progress" });
    }

    const [brk] = await Promise.all([
      this.prisma.workBreak.create({
        data: {
          companyId: user.companyId,
          employeeId: session.employeeId,
          sessionId: session.id,
          category: dto.category,
          note: dto.note,
          startedAt: now,
        },
      }),
      this.prisma.workSession.update({
        where: { id: session.id },
        data: { status: "on_break" },
      }),
    ]);
    return brk;
  }

  async endBreak(user: RequestUser) {
    const { session } = await this.getTodaySessionOrThrow(user);
    const openBreak = await this.prisma.workBreak.findFirst({
      where: { sessionId: session.id, endedAt: null },
      orderBy: { startedAt: "desc" },
    });
    if (!openBreak) {
      throw new ConflictException({ code: "no_active_break", message: "No active break to end" });
    }

    const now = new Date();
    const endAt = now > session.expectedEndAt ? session.expectedEndAt : now;
    const mins = minutesBetween(openBreak.startedAt, endAt);
    const pastCutoff = now >= session.expectedEndAt;

    const [updatedBreak] = await Promise.all([
      this.prisma.workBreak.update({
        where: { id: openBreak.id },
        data: { endedAt: endAt, durationMinutes: mins },
      }),
      this.prisma.workSession.update({
        where: { id: session.id },
        data: {
          breakMinutes: { increment: mins },
          status: pastCutoff ? "stopped" : "active",
          ...(pastCutoff ? { stopReason: "cutoff", endedAt: session.expectedEndAt, isTrackingEnabled: false } : {}),
        },
      }),
    ]);
    return updatedBreak;
  }

  async classifyIdle(user: RequestUser, id: string, dto: ClassifyIdleInput) {
    const employee = await this.employeeOf(user);
    const idle = await this.prisma.workIdleInterval.findFirst({
      where: { id, companyId: user.companyId, employeeId: employee.id },
    });
    if (!idle) {
      throw new NotFoundException({ code: "not_found", message: "Idle interval not found" });
    }
    return this.prisma.workIdleInterval.update({
      where: { id: idle.id },
      data: {
        classification: dto.classification,
        note: dto.note ?? idle.note,
      },
    });
  }
}
