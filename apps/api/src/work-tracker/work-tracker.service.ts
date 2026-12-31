import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException, UnauthorizedException } from "@nestjs/common";
import { Cron } from "@nestjs/schedule";
import { createHash, randomBytes } from "node:crypto";
import { PrismaService } from "../prisma/prisma.service";
import { AuditService } from "../common/audit.service";
import { RequestUser } from "../common/decorators";
import { dateOnly, minutesBetween, pageParams, pageResult, todayInTz, ymdOf } from "../common/utils";
import { zonedTimeToUtc } from "../attendance/attendance.service";
import {
  WORK_ACTIVITY_LABELS,
  WORK_BREAK_LABELS,
  type ClassifyIdleInput,
  type CollectorUsageBatchInput,
  type CompleteWorkTaskInput,
  type CreateOvertimeRequestInput,
  type CreateWorkActivityInput,
  type CreateWorkTaskInput,
  type DecideOvertimeInput,
  type ListOvertimeQuery,
  type ListWorkTasksQuery,
  type MonitoringPolicyInput,
  type RegisterDeviceInput,
  type ReviewWorkTaskInput,
  type StartBreakInput,
  type UpdateWorkActivityInput,
  type UpdateWorkTaskInput,
  type UpsertAppRuleInput,
  type WorkSessionHeartbeatInput,
  type WorkSessionHistoryQuery,
  type WorkSessionStartInput,
  type WorkSessionStopInput,
  type WorkTrackerReportsQuery,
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

  /** Closes any open activities, breaks, and task timers when a session ends. */
  private async closeOpenIntervals(sessionId: string, endAt: Date) {
    const [openActivities, openBreaks, openTaskEntries] = await Promise.all([
      this.prisma.workActivity.findMany({ where: { sessionId, endedAt: null } }),
      this.prisma.workBreak.findMany({ where: { sessionId, endedAt: null } }),
      this.prisma.taskTimeEntry.findMany({ where: { sessionId, endedAt: null } }),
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
      ...openTaskEntries.map(async (te) => {
        const mins = minutesBetween(te.startedAt, endAt);
        await this.prisma.taskTimeEntry.update({
          where: { id: te.id },
          data: { endedAt: endAt, durationMinutes: mins },
        });
        await this.prisma.workTask.update({
          where: { id: te.taskId },
          data: {
            actualMinutes: { increment: mins },
            status: "paused",
          },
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
    const { policy, session: initialSession } = await this.getTodaySessionOrThrow(user);
    if (!policy.allowManualActivities) {
      throw new ForbiddenException({ code: "manual_activities_disabled", message: "Manual work activity logging is disabled" });
    }

    const run = async (tx: Pick<PrismaService, "workSession" | "workActivity" | "workBreak">) => {
      const session = (await tx.workSession.findUnique({ where: { id: initialSession.id } })) ?? initialSession;
      const now = new Date();
      if (session.endedAt || !session.isTrackingEnabled || now >= session.expectedEndAt) {
        throw new ConflictException({ code: "session_closed", message: "Cannot add activities after checkout or scheduled cutoff" });
      }

      const [existing, breaks] = await Promise.all([
        tx.workActivity.findMany({
          where: { sessionId: session.id },
          orderBy: { startedAt: "asc" },
        }),
        tx.workBreak.findMany({
          where: { sessionId: session.id },
          orderBy: { startedAt: "asc" },
        }),
      ]);

      if (dto.mode === "live") {
        if (session.status === "on_break") {
          throw new ConflictException({ code: "on_break", message: "End your break before starting a live work activity" });
        }
        const open = existing.find((a) => !a.endedAt);
        if (open) {
          throw new ConflictException({ code: "overlapping_activity", message: "End your current activity before starting another" });
        }
        return tx.workActivity.create({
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

      const overlapsActivity = existing.some((a) => {
        const aEnd = a.endedAt ?? now;
        return a.startedAt < end && aEnd > start;
      });
      if (overlapsActivity) {
        throw new ConflictException({ code: "overlapping_activity", message: "This time range overlaps with an existing activity" });
      }
      const overlapsBreak = breaks.some((b) => {
        const bEnd = b.endedAt ?? now;
        return b.startedAt < end && bEnd > start;
      });
      if (overlapsBreak) {
        throw new ConflictException({ code: "overlapping_break", message: "This time range overlaps with a recorded break" });
      }

      return tx.workActivity.create({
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
    };

    if (typeof this.prisma.$transaction === "function") {
      return this.prisma.$transaction((tx) => run(tx));
    }
    return run(this.prisma);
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

  /**
   * Starts a break for the current active session.
   * Consistent rule: if a live WorkActivity is open, it is safely ended at `now`
   * inside the same transaction so activity and break records never overlap.
   */
  async startBreak(user: RequestUser, dto: StartBreakInput) {
    const { session: initialSession } = await this.getTodaySessionOrThrow(user);

    const run = async (tx: Pick<PrismaService, "workSession" | "workActivity" | "workBreak">) => {
      const session = (await tx.workSession.findUnique({ where: { id: initialSession.id } })) ?? initialSession;
      const now = new Date();
      if (session.endedAt || !session.isTrackingEnabled || now >= session.expectedEndAt) {
        throw new ConflictException({ code: "session_closed", message: "Cannot start a break after checkout or cutoff" });
      }
      if (session.status === "on_break") {
        throw new ConflictException({ code: "already_on_break", message: "A break is already in progress" });
      }
      const openBreak = await tx.workBreak.findFirst({ where: { sessionId: session.id, endedAt: null } });
      if (openBreak) {
        throw new ConflictException({ code: "already_on_break", message: "A break is already in progress" });
      }

      // Atomic state transition: prevents concurrent startBreak race conditions
      if (typeof tx.workSession.updateMany === "function") {
        const transitioned = await tx.workSession.updateMany({
          where: { id: session.id, status: "active", endedAt: null },
          data: { status: "on_break" },
        });
        if (transitioned.count === 0) {
          throw new ConflictException({
            code: "already_on_break",
            message: "A break is already in progress or session is not active",
          });
        }
      } else {
        await tx.workSession.update({
          where: { id: session.id },
          data: { status: "on_break" },
        });
      }

      // Safely end any open live WorkActivity at `now`
      const openActivity = await tx.workActivity.findFirst({ where: { sessionId: session.id, endedAt: null } });
      if (openActivity) {
        await tx.workActivity.update({
          where: { id: openActivity.id },
          data: {
            endedAt: now,
            durationMinutes: minutesBetween(openActivity.startedAt, now),
          },
        });
      }

      return tx.workBreak.create({
        data: {
          companyId: user.companyId,
          employeeId: session.employeeId,
          sessionId: session.id,
          category: dto.category,
          note: dto.note,
          startedAt: now,
        },
      });
    };

    if (typeof this.prisma.$transaction === "function") {
      return this.prisma.$transaction((tx) => run(tx));
    }
    return run(this.prisma);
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

  // ── Phase 3: Task Management ──────────────────────────────────────

  private async canManageEmployee(user: RequestUser, targetEmployeeId: string): Promise<boolean> {
    if (user.role === "hr" || user.role === "md") return true;
    if (!user.employeeId) return false;
    const target = await this.prisma.employee.findFirst({
      where: { id: targetEmployeeId, companyId: user.companyId },
      select: { id: true, managerId: true, department: { select: { headEmployeeId: true } } },
    });
    if (!target) return false;
    return target.managerId === user.employeeId || target.department?.headEmployeeId === user.employeeId;
  }

  async createTask(user: RequestUser, dto: CreateWorkTaskInput) {
    const assignee = await this.prisma.employee.findFirst({
      where: { id: dto.assignedToId, companyId: user.companyId },
      select: { id: true, fullName: true },
    });
    if (!assignee) {
      throw new NotFoundException({ code: "employee_not_found", message: "Assigned employee not found" });
    }
    const allowed = await this.canManageEmployee(user, assignee.id);
    if (!allowed) {
      throw new ForbiddenException({ code: "forbidden", message: "Only HR, MD, or the employee's manager can assign tasks" });
    }

    const task = await this.prisma.workTask.create({
      data: {
        companyId: user.companyId,
        assignedToId: assignee.id,
        assignedById: user.employeeId ?? undefined,
        customerId: dto.customerId,
        projectName: dto.projectName,
        title: dto.title,
        description: dto.description,
        priority: dto.priority,
        dueDate: dto.dueDate ? dateOnly(dto.dueDate) : undefined,
        estimatedMinutes: dto.estimatedMinutes,
      },
      include: {
        assignedTo: { select: { id: true, fullName: true, employeeCode: true } },
        customer: { select: { id: true, name: true } },
      },
    });
    await this.audit.log({
      companyId: user.companyId,
      actorId: user.userId,
      action: "work_tracker.task_created",
      entityType: "WorkTask",
      entityId: task.id,
      after: { title: task.title, assignedToId: task.assignedToId, priority: task.priority },
    });
    return task;
  }

  async listTasks(user: RequestUser, query: ListWorkTasksQuery) {
    const { skip, take, page, pageSize } = pageParams(query.page, query.pageSize);
    const isAdmin = user.role === "hr" || user.role === "md";

    const where: Record<string, unknown> = {
      companyId: user.companyId,
      ...(query.status ? { status: query.status } : {}),
    };

    if (isAdmin) {
      if (query.assignedToId) where.assignedToId = query.assignedToId;
    } else {
      if (!user.employeeId) {
        return pageResult([], 0, page, pageSize);
      }
      if (query.assignedToId && query.assignedToId !== user.employeeId) {
        const canManage = await this.canManageEmployee(user, query.assignedToId);
        if (!canManage) {
          throw new ForbiddenException({ code: "forbidden", message: "You can only view your own or direct-report tasks" });
        }
        where.assignedToId = query.assignedToId;
      } else if (!query.assignedToId) {
        where.OR = [
          { assignedToId: user.employeeId },
          { assignedTo: { managerId: user.employeeId } },
          { assignedTo: { department: { headEmployeeId: user.employeeId } } },
        ];
      } else {
        where.assignedToId = user.employeeId;
      }
    }

    if (query.search) {
      where.title = { contains: query.search, mode: "insensitive" };
    }

    const [rows, total] = await Promise.all([
      this.prisma.workTask.findMany({
        where,
        orderBy: [{ createdAt: "desc" }],
        skip,
        take,
        include: {
          assignedTo: { select: { id: true, fullName: true, employeeCode: true } },
          assignedBy: { select: { id: true, fullName: true } },
          customer: { select: { id: true, name: true } },
        },
      }),
      this.prisma.workTask.count({ where }),
    ]);

    return pageResult(
      rows.map((t) => ({
        ...t,
        dueDate: t.dueDate ? ymdOf(t.dueDate) : null,
      })),
      total,
      page,
      pageSize,
    );
  }

  async updateTask(user: RequestUser, id: string, dto: UpdateWorkTaskInput) {
    const task = await this.prisma.workTask.findFirst({
      where: { id, companyId: user.companyId },
    });
    if (!task) throw new NotFoundException({ code: "not_found", message: "Task not found" });

    const isManager = await this.canManageEmployee(user, task.assignedToId);
    const isAssignee = user.employeeId === task.assignedToId;
    if (!isManager && !isAssignee) {
      throw new ForbiddenException({ code: "forbidden", message: "You do not have permission to update this task" });
    }

    return this.prisma.workTask.update({
      where: { id: task.id },
      data: {
        ...(isManager && dto.title !== undefined ? { title: dto.title } : {}),
        ...(isManager && dto.description !== undefined ? { description: dto.description } : {}),
        ...(isManager && dto.priority !== undefined ? { priority: dto.priority } : {}),
        ...(isManager && dto.dueDate !== undefined ? { dueDate: dto.dueDate ? dateOnly(dto.dueDate) : null } : {}),
        ...(isManager && dto.estimatedMinutes !== undefined ? { estimatedMinutes: dto.estimatedMinutes } : {}),
        ...(dto.progressNotes !== undefined ? { progressNotes: dto.progressNotes } : {}),
        ...(dto.deliverableUrl !== undefined ? { deliverableUrl: dto.deliverableUrl || null } : {}),
      },
    });
  }

  async startTask(user: RequestUser, id: string) {
    const { session, employee } = await this.getTodaySessionOrThrow(user);
    const now = new Date();
    if (session.endedAt || !session.isTrackingEnabled || now >= session.expectedEndAt) {
      throw new ConflictException({ code: "session_closed", message: "Start an active work session before starting a task" });
    }

    const task = await this.prisma.workTask.findFirst({
      where: { id, companyId: user.companyId, assignedToId: employee.id },
    });
    if (!task) throw new NotFoundException({ code: "not_found", message: "Task not found" });
    if (task.status === "approved" || task.status === "in_review") {
      throw new ConflictException({ code: "task_closed", message: "Task is already submitted or approved" });
    }

    const openTimer = await this.prisma.taskTimeEntry.findFirst({
      where: { companyId: user.companyId, employeeId: employee.id, endedAt: null },
    });
    if (openTimer) {
      throw new ConflictException({
        code: "task_timer_already_running",
        message: "Pause your currently running task before starting another",
      });
    }

    const [, updatedTask] = await Promise.all([
      this.prisma.taskTimeEntry.create({
        data: {
          companyId: user.companyId,
          employeeId: employee.id,
          taskId: task.id,
          sessionId: session.id,
          startedAt: now,
        },
      }),
      this.prisma.workTask.update({
        where: { id: task.id },
        data: {
          status: "in_progress",
          startedAt: task.startedAt ?? now,
        },
      }),
    ]);
    return updatedTask;
  }

  async pauseTask(user: RequestUser, id: string) {
    const employee = await this.employeeOf(user);
    const task = await this.prisma.workTask.findFirst({
      where: { id, companyId: user.companyId, assignedToId: employee.id },
    });
    if (!task) throw new NotFoundException({ code: "not_found", message: "Task not found" });

    const openTimer = await this.prisma.taskTimeEntry.findFirst({
      where: { taskId: task.id, employeeId: employee.id, endedAt: null },
      orderBy: { startedAt: "desc" },
    });
    if (!openTimer) {
      throw new ConflictException({ code: "no_active_timer", message: "This task does not have an active timer" });
    }

    const now = new Date();
    const mins = minutesBetween(openTimer.startedAt, now);
    const [, updatedTask] = await Promise.all([
      this.prisma.taskTimeEntry.update({
        where: { id: openTimer.id },
        data: { endedAt: now, durationMinutes: mins },
      }),
      this.prisma.workTask.update({
        where: { id: task.id },
        data: {
          status: "paused",
          actualMinutes: { increment: mins },
        },
      }),
    ]);
    return updatedTask;
  }

  async completeTask(user: RequestUser, id: string, dto: CompleteWorkTaskInput) {
    const employee = await this.employeeOf(user);
    const task = await this.prisma.workTask.findFirst({
      where: { id, companyId: user.companyId, assignedToId: employee.id },
    });
    if (!task) throw new NotFoundException({ code: "not_found", message: "Task not found" });
    if (task.status === "approved") {
      throw new ConflictException({ code: "already_approved", message: "Task is already approved" });
    }

    const now = new Date();
    const openTimer = await this.prisma.taskTimeEntry.findFirst({
      where: { taskId: task.id, employeeId: employee.id, endedAt: null },
      orderBy: { startedAt: "desc" },
    });
    let addedMins = 0;
    if (openTimer) {
      addedMins = minutesBetween(openTimer.startedAt, now);
      await this.prisma.taskTimeEntry.update({
        where: { id: openTimer.id },
        data: { endedAt: now, durationMinutes: addedMins },
      });
    }

    return this.prisma.workTask.update({
      where: { id: task.id },
      data: {
        status: "in_review",
        completedAt: now,
        ...(addedMins > 0 ? { actualMinutes: { increment: addedMins } } : {}),
        ...(dto.progressNotes !== undefined ? { progressNotes: dto.progressNotes } : {}),
        ...(dto.deliverableUrl !== undefined ? { deliverableUrl: dto.deliverableUrl || null } : {}),
      },
    });
  }

  async reviewTask(user: RequestUser, id: string, dto: ReviewWorkTaskInput) {
    const task = await this.prisma.workTask.findFirst({
      where: { id, companyId: user.companyId },
    });
    if (!task) throw new NotFoundException({ code: "not_found", message: "Task not found" });

    const allowed = await this.canManageEmployee(user, task.assignedToId);
    if (!allowed) {
      throw new ForbiddenException({ code: "forbidden", message: "Only HR, MD, or the employee's manager can review tasks" });
    }
    if (task.status !== "in_review") {
      throw new ConflictException({ code: "not_in_review", message: "Only submitted tasks in review can be approved or rejected" });
    }

    const updated = await this.prisma.workTask.update({
      where: { id: task.id },
      data: {
        status: dto.decision,
        reviewedById: user.employeeId ?? user.userId,
        reviewedAt: new Date(),
        reviewNote: dto.reviewNote,
      },
    });
    await this.audit.log({
      companyId: user.companyId,
      actorId: user.userId,
      action: `work_tracker.task_${dto.decision}`,
      entityType: "WorkTask",
      entityId: task.id,
      after: { status: dto.decision, reviewNote: dto.reviewNote },
    });
    return updated;
  }

  // ── Phase 5: Optional Collector, Devices & App Rules ──────────────

  private hashDeviceToken(token: string) {
    return createHash("sha256").update(token).digest("hex");
  }

  async registerDevice(user: RequestUser, dto: RegisterDeviceInput) {
    const employee = await this.employeeOf(user);
    const rawToken = randomBytes(32).toString("hex");
    const tokenHash = this.hashDeviceToken(rawToken);
    const device = await this.prisma.deviceRegistration.create({
      data: {
        companyId: user.companyId,
        employeeId: employee.id,
        deviceName: dto.deviceName,
        platform: dto.platform,
        tokenHash,
        status: "active",
      },
      select: { id: true, deviceName: true, platform: true, status: true, createdAt: true },
    });
    await this.audit.log({
      companyId: user.companyId,
      actorId: user.userId,
      action: "work_tracker.device_registered",
      entityType: "DeviceRegistration",
      entityId: device.id,
      after: { deviceName: device.deviceName, platform: device.platform },
    });
    return { device, token: rawToken };
  }

  async listDevices(user: RequestUser) {
    const isAdmin = user.role === "hr" || user.role === "md";
    return this.prisma.deviceRegistration.findMany({
      where: {
        companyId: user.companyId,
        ...(!isAdmin && user.employeeId ? { employeeId: user.employeeId } : {}),
      },
      select: {
        id: true,
        employeeId: true,
        deviceName: true,
        platform: true,
        status: true,
        lastSeenAt: true,
        createdAt: true,
      },
      orderBy: { createdAt: "desc" },
    });
  }

  async revokeDevice(user: RequestUser, id: string) {
    const device = await this.prisma.deviceRegistration.findFirst({
      where: { id, companyId: user.companyId },
    });
    if (!device) throw new NotFoundException({ code: "not_found", message: "Device not found" });
    const isAdmin = user.role === "hr" || user.role === "md";
    if (!isAdmin && device.employeeId !== user.employeeId) {
      throw new ForbiddenException({ code: "forbidden", message: "You can only revoke your own device" });
    }
    const updated = await this.prisma.deviceRegistration.update({
      where: { id: device.id },
      data: { status: "revoked" },
      select: { id: true, deviceName: true, status: true },
    });
    await this.audit.log({
      companyId: user.companyId,
      actorId: user.userId,
      action: "work_tracker.device_revoked",
      entityType: "DeviceRegistration",
      entityId: device.id,
    });
    return updated;
  }

  async listAppRules(user: RequestUser) {
    return this.prisma.applicationRule.findMany({
      where: { companyId: user.companyId },
      orderBy: { displayName: "asc" },
    });
  }

  async upsertAppRule(user: RequestUser, dto: UpsertAppRuleInput) {
    return this.prisma.applicationRule.upsert({
      where: { companyId_pattern: { companyId: user.companyId, pattern: dto.pattern.toLowerCase() } },
      update: { displayName: dto.displayName, classification: dto.classification },
      create: {
        companyId: user.companyId,
        pattern: dto.pattern.toLowerCase(),
        displayName: dto.displayName,
        classification: dto.classification,
      },
    });
  }

  private async authenticateDevice(deviceToken: string) {
    if (!deviceToken) {
      throw new UnauthorizedException({ code: "missing_device_token", message: "Device token required" });
    }
    const device = await this.prisma.deviceRegistration.findUnique({
      where: { tokenHash: this.hashDeviceToken(deviceToken) },
    });
    if (!device || device.status !== "active") {
      throw new UnauthorizedException({ code: "invalid_device_token", message: "Device token is invalid or revoked" });
    }
    return device;
  }

  async collectorStatus(deviceToken: string) {
    const device = await this.authenticateDevice(deviceToken);
    const company = await this.companyOf(device.companyId);
    const policy = await this.getOrCreatePolicy(company.id, company.timezone);
    const tz = policy.timezone || company.timezone || "Asia/Kolkata";
    const workDate = dateOnly(todayInTz(tz));
    const session = await this.prisma.workSession.findUnique({
      where: { employeeId_workDate: { employeeId: device.employeeId, workDate } },
    });
    const now = new Date();
    const active = Boolean(
      policy.enabled &&
        session &&
        session.isTrackingEnabled &&
        !session.endedAt &&
        now < session.expectedEndAt &&
        (device.platform === "browser_extension" ? policy.allowBrowserExtension : policy.allowDesktopCollector),
    );
    return { active, expectedEndAt: session?.expectedEndAt ?? null };
  }

  async ingestCollectorUsage(deviceToken: string, dto: CollectorUsageBatchInput) {
    const device = await this.authenticateDevice(deviceToken);
    const company = await this.companyOf(device.companyId);
    const policy = await this.getOrCreatePolicy(company.id, company.timezone);

    if (!policy.enabled) {
      throw new ForbiddenException({ code: "monitoring_disabled", message: "Work tracking is disabled" });
    }
    if (dto.source === "desktop_agent" && !policy.allowDesktopCollector) {
      throw new ForbiddenException({ code: "collector_disabled", message: "Desktop collector is disabled by policy" });
    }
    if (dto.source === "browser_extension" && !policy.allowBrowserExtension) {
      throw new ForbiddenException({ code: "extension_disabled", message: "Browser extension is disabled by policy" });
    }

    const tz = policy.timezone || company.timezone || "Asia/Kolkata";
    const workDate = dateOnly(todayInTz(tz));
    const session = await this.prisma.workSession.findUnique({
      where: { employeeId_workDate: { employeeId: device.employeeId, workDate } },
    });
    const now = new Date();
    if (!session || session.endedAt || !session.isTrackingEnabled || now >= session.expectedEndAt) {
      throw new ConflictException({ code: "session_closed", message: "No active work session; collection stopped" });
    }

    const rules = await this.prisma.applicationRule.findMany({ where: { companyId: company.id } });
    let stored = 0;
    let redacted = 0;

    for (const item of dto.items) {
      const start = new Date(item.startedAt);
      const end = new Date(item.endedAt);
      if (end <= start || start < session.startedAt || end > session.expectedEndAt) continue;

      const lower = item.appOrDomain.toLowerCase();
      const matched = rules.find((r) => lower.includes(r.pattern));
      const classification = matched?.classification ?? "work";

      // Privacy boundary: never store detailed personal or restricted application activity
      if (classification === "personal" || classification === "restricted") {
        redacted += 1;
        continue;
      }

      await this.prisma.applicationUsage.create({
        data: {
          companyId: company.id,
          employeeId: device.employeeId,
          sessionId: session.id,
          source: dto.source,
          appOrDomain: matched ? matched.displayName : item.appOrDomain,
          classification,
          startedAt: start,
          endedAt: end,
          durationMinutes: minutesBetween(start, end),
          idleMinutes: item.idleMinutes,
        },
      });
      stored += 1;
    }

    await this.prisma.deviceRegistration.update({
      where: { id: device.id },
      data: { lastSeenAt: now },
    });

    return { stored, redacted };
  }

  // ── Phase 6: Overtime & Management Reports ────────────────────────

  async createOvertimeRequest(user: RequestUser, dto: CreateOvertimeRequestInput) {
    const company = await this.companyOf(user.companyId);
    const employee = await this.employeeOf(user);
    const start = new Date(dto.startedAt);
    const end = new Date(dto.endedAt);
    if (end <= start) {
      throw new BadRequestException({ code: "invalid_time_range", message: "End time must be after start time" });
    }
    const workDate = dateOnly(dto.workDate ?? todayInTz(company.timezone));
    const durationMinutes = minutesBetween(start, end);

    const created = await this.prisma.overtimeRequest.create({
      data: {
        companyId: company.id,
        employeeId: employee.id,
        workDate,
        startedAt: start,
        endedAt: end,
        durationMinutes,
        type: dto.type,
        reason: dto.reason,
        taskId: dto.taskId,
        customerId: dto.customerId,
        projectName: dto.projectName,
        status: "pending",
        payableApproved: false,
      },
    });
    await this.audit.log({
      companyId: company.id,
      actorId: user.userId,
      action: "work_tracker.overtime_requested",
      entityType: "OvertimeRequest",
      entityId: created.id,
      after: { durationMinutes, type: dto.type },
    });
    return created;
  }

  async listOvertimeRequests(user: RequestUser, query: ListOvertimeQuery) {
    const { skip, take, page, pageSize } = pageParams(query.page, query.pageSize);
    const isAdmin = user.role === "hr" || user.role === "md";

    const where: Record<string, unknown> = {
      companyId: user.companyId,
      ...(query.status ? { status: query.status } : {}),
    };

    if (isAdmin) {
      if (query.employeeId) where.employeeId = query.employeeId;
    } else {
      if (!user.employeeId) return pageResult([], 0, page, pageSize);
      where.OR = [
        { employeeId: user.employeeId },
        { employee: { managerId: user.employeeId } },
        { employee: { department: { headEmployeeId: user.employeeId } } },
      ];
    }

    const [rows, total] = await Promise.all([
      this.prisma.overtimeRequest.findMany({
        where,
        orderBy: [{ createdAt: "desc" }],
        skip,
        take,
        include: {
          employee: { select: { id: true, fullName: true, employeeCode: true } },
        },
      }),
      this.prisma.overtimeRequest.count({ where }),
    ]);

    return pageResult(
      rows.map((r) => ({ ...r, workDate: ymdOf(r.workDate) })),
      total,
      page,
      pageSize,
    );
  }

  async decideOvertimeRequest(user: RequestUser, id: string, dto: DecideOvertimeInput) {
    const req = await this.prisma.overtimeRequest.findFirst({
      where: { id, companyId: user.companyId },
    });
    if (!req) throw new NotFoundException({ code: "not_found", message: "Overtime request not found" });

    const allowed = await this.canManageEmployee(user, req.employeeId);
    if (!allowed) {
      throw new ForbiddenException({ code: "forbidden", message: "Only HR, MD, or the employee's manager can decide overtime" });
    }
    if (req.status !== "pending") {
      throw new ConflictException({ code: "already_decided", message: "Overtime request has already been decided" });
    }

    const payableApproved = dto.decision === "approved" ? Boolean(dto.payableApproved) : false;
    const updated = await this.prisma.overtimeRequest.update({
      where: { id: req.id },
      data: {
        status: dto.decision,
        payableApproved,
        decidedById: user.employeeId ?? user.userId,
        decidedAt: new Date(),
        decisionNote: dto.decisionNote,
      },
    });
    await this.audit.log({
      companyId: user.companyId,
      actorId: user.userId,
      action: `work_tracker.overtime_${dto.decision}`,
      entityType: "OvertimeRequest",
      entityId: req.id,
      after: { status: dto.decision, payableApproved },
    });
    return updated;
  }

  async managementReport(user: RequestUser, query: WorkTrackerReportsQuery) {
    const company = await this.companyOf(user.companyId);
    const policy = await this.getOrCreatePolicy(company.id, company.timezone);
    const tz = policy.timezone || company.timezone || "Asia/Kolkata";
    const dateStr = query.date ?? todayInTz(tz);
    const workDate = dateOnly(dateStr);

    const isAdmin = user.role === "hr" || user.role === "md";
    const empWhere: Record<string, unknown> = {
      companyId: company.id,
      employmentStatus: "active",
      ...(query.departmentId ? { departmentId: query.departmentId } : {}),
      ...(query.employeeId ? { id: query.employeeId } : {}),
    };
    if (!isAdmin) {
      if (!user.employeeId) {
        throw new ForbiddenException({ code: "forbidden", message: "Management access required" });
      }
      empWhere.OR = [
        { managerId: user.employeeId },
        { department: { headEmployeeId: user.employeeId } },
      ];
    }

    const employees = await this.prisma.employee.findMany({
      where: empWhere,
      select: {
        id: true,
        fullName: true,
        employeeCode: true,
        department: { select: { id: true, name: true } },
        designation: { select: { title: true } },
      },
      orderBy: { fullName: "asc" },
    });

    const empIds = employees.map((e) => e.id);
    if (empIds.length === 0) {
      return {
        date: dateStr,
        timezone: tz,
        summary: {
          checkedInCount: 0,
          activeSessionsCount: 0,
          stoppedSessionsCount: 0,
          totalActiveMinutes: 0,
          totalIdleMinutes: 0,
          totalBreakMinutes: 0,
          manualActivitiesCount: 0,
          fieldVisitsCount: 0,
          pendingOvertimeCount: 0,
        },
        employees: [],
        departments: [],
        appUsageSummary: [],
      };
    }

    const [attendances, sessions, activities, visits, pendingOvertime, appUsages] = await Promise.all([
      this.prisma.attendanceRecord.findMany({
        where: { companyId: company.id, employeeId: { in: empIds }, workDate },
      }),
      this.prisma.workSession.findMany({
        where: { companyId: company.id, employeeId: { in: empIds }, workDate },
      }),
      this.prisma.workActivity.findMany({
        where: {
          companyId: company.id,
          employeeId: { in: empIds },
          session: { workDate },
          ...(query.category ? { category: query.category } : {}),
        },
      }),
      this.prisma.fieldVisit.findMany({
        where: { companyId: company.id, employeeId: { in: empIds }, visitDate: workDate },
      }),
      this.prisma.overtimeRequest.count({
        where: { companyId: company.id, employeeId: { in: empIds }, status: "pending" },
      }),
      this.prisma.applicationUsage.findMany({
        where: {
          companyId: company.id,
          employeeId: { in: empIds },
          classification: "work",
          session: { workDate },
        },
      }),
    ]);

    const attByEmp = new Map<string, (typeof attendances)[number]>(attendances.map((a) => [a.employeeId, a]));
    const sessByEmp = new Map<string, (typeof sessions)[number]>(sessions.map((s) => [s.employeeId, s]));

    const employeeRows = employees.map((emp) => {
      const att = attByEmp.get(emp.id);
      const sess = sessByEmp.get(emp.id);
      const empActs = activities.filter((a) => a.employeeId === emp.id);
      const empVisits = visits.filter((v) => v.employeeId === emp.id);
      const empApps = appUsages.filter((u) => u.employeeId === emp.id);

      return {
        employeeId: emp.id,
        employeeCode: emp.employeeCode,
        fullName: emp.fullName,
        department: emp.department?.name ?? "Unassigned",
        designation: emp.designation?.title ?? "—",
        checkedIn: Boolean(att?.checkInAt && !att?.checkOutAt),
        checkInAt: att?.checkInAt ?? null,
        checkOutAt: att?.checkOutAt ?? null,
        sessionStatus: sess?.status ?? "not_started",
        activeMinutes: sess?.activeMinutes ?? 0,
        idleMinutes: sess?.idleMinutes ?? 0,
        breakMinutes: sess?.breakMinutes ?? 0,
        manualActivitiesCount: empActs.length,
        fieldVisitsCount: empVisits.length,
        collectorDataStatus: empApps.length > 0 ? "available" : "unavailable",
      };
    });

    const deptMap = new Map<string, { department: string; employees: number; activeSessions: number; activeMinutes: number; breakMinutes: number; fieldVisits: number }>();
    for (const row of employeeRows) {
      const cur = deptMap.get(row.department) ?? {
        department: row.department,
        employees: 0,
        activeSessions: 0,
        activeMinutes: 0,
        breakMinutes: 0,
        fieldVisits: 0,
      };
      cur.employees += 1;
      if (row.sessionStatus === "active" || row.sessionStatus === "on_break") cur.activeSessions += 1;
      cur.activeMinutes += row.activeMinutes;
      cur.breakMinutes += row.breakMinutes;
      cur.fieldVisits += row.fieldVisitsCount;
      deptMap.set(row.department, cur);
    }

    const appMap = new Map<string, number>();
    for (const u of appUsages) {
      appMap.set(u.appOrDomain, (appMap.get(u.appOrDomain) ?? 0) + u.durationMinutes);
    }

    return {
      date: dateStr,
      timezone: tz,
      summary: {
        checkedInCount: employeeRows.filter((r) => r.checkedIn).length,
        activeSessionsCount: employeeRows.filter((r) => r.sessionStatus === "active" || r.sessionStatus === "on_break").length,
        stoppedSessionsCount: employeeRows.filter((r) => r.sessionStatus === "stopped" || r.sessionStatus === "completed" || r.sessionStatus === "interrupted").length,
        totalActiveMinutes: employeeRows.reduce((s, r) => s + r.activeMinutes, 0),
        totalIdleMinutes: employeeRows.reduce((s, r) => s + r.idleMinutes, 0),
        totalBreakMinutes: employeeRows.reduce((s, r) => s + r.breakMinutes, 0),
        manualActivitiesCount: activities.length,
        fieldVisitsCount: visits.length,
        pendingOvertimeCount: pendingOvertime,
      },
      employees: employeeRows,
      departments: Array.from(deptMap.values()),
      appUsageSummary: Array.from(appMap.entries())
        .map(([appOrDomain, durationMinutes]) => ({ appOrDomain, durationMinutes }))
        .sort((a, b) => b.durationMinutes - a.durationMinutes),
    };
  }

  async employeeTimeline(user: RequestUser, targetEmployeeId: string, dateStr?: string) {
    const allowed = user.employeeId === targetEmployeeId || (await this.canManageEmployee(user, targetEmployeeId));
    if (!allowed) {
      throw new ForbiddenException({ code: "forbidden", message: "You do not have permission to view this timeline" });
    }
    const company = await this.companyOf(user.companyId);
    const target = await this.prisma.employee.findFirst({
      where: { id: targetEmployeeId, companyId: company.id },
      select: { id: true, fullName: true, employeeCode: true },
    });
    if (!target) throw new NotFoundException({ code: "not_found", message: "Employee not found" });

    const ymd = dateStr ?? todayInTz(company.timezone);
    const workDate = dateOnly(ymd);

    const [attendance, session, visits] = await Promise.all([
      this.prisma.attendanceRecord.findUnique({
        where: { employeeId_workDate: { employeeId: target.id, workDate } },
      }),
      this.prisma.workSession.findUnique({
        where: { employeeId_workDate: { employeeId: target.id, workDate } },
      }),
      this.prisma.fieldVisit.findMany({
        where: { companyId: company.id, employeeId: target.id, visitDate: workDate },
        include: { customer: { select: { name: true } } },
      }),
    ]);

    const [activities, breaks] = session
      ? await Promise.all([
          this.prisma.workActivity.findMany({ where: { sessionId: session.id }, orderBy: { startedAt: "asc" } }),
          this.prisma.workBreak.findMany({ where: { sessionId: session.id }, orderBy: { startedAt: "asc" } }),
        ])
      : [[], []];

    const timeline: TimelineEvent[] = [];
    if (attendance?.checkInAt) {
      timeline.push({ timestamp: attendance.checkInAt.toISOString(), label: "Checked in", kind: "checkin" });
    }
    if (session) {
      timeline.push({ timestamp: session.startedAt.toISOString(), label: "Work tracking started", kind: "tracking_start" });
      for (const act of activities) {
        timeline.push({
          timestamp: act.startedAt.toISOString(),
          label: `${WORK_ACTIVITY_LABELS[act.category] ?? act.category}: ${act.description}`,
          kind: "activity",
          detail: act.endedAt ? `${act.durationMinutes}m` : "In progress",
          isManual: act.isManualSubmission,
        });
      }
      for (const brk of breaks) {
        timeline.push({
          timestamp: brk.startedAt.toISOString(),
          label: WORK_BREAK_LABELS[brk.category] ?? brk.category,
          kind: "break",
          detail: brk.endedAt ? `${brk.durationMinutes}m` : "On break",
        });
      }
      if (session.endedAt) {
        timeline.push({
          timestamp: session.endedAt.toISOString(),
          label: `Tracking stopped (${session.stopReason ?? "stopped"})`,
          kind: session.stopReason === "interrupted" ? "interrupted" : "tracking_stop",
        });
      }
    }
    for (const v of visits) {
      if (v.startedAt) {
        timeline.push({
          timestamp: v.startedAt.toISOString(),
          label: `Field visit: ${v.customer.name}`,
          kind: "activity",
          detail: v.endedAt ? `${v.durationMinutes}m` : "Active",
        });
      }
    }
    if (attendance?.checkOutAt) {
      timeline.push({ timestamp: attendance.checkOutAt.toISOString(), label: "Checked out", kind: "checkout" });
    }
    timeline.sort((a, b) => new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime());

    return { employee: target, date: ymd, attendance, session, timeline };
  }
}
