jest.mock("@nestjs/schedule", () => ({
  Cron: () => () => undefined,
}));

import { ConflictException, ForbiddenException } from "@nestjs/common";
import { zonedLocalToIso } from "@hrms/shared";
import { WorkTrackerService } from "./work-tracker.service";
import type { RequestUser } from "../common/decorators";

const empUser: RequestUser = {
  userId: "u-1",
  companyId: "c-1",
  role: "employee",
  email: "emp@example.com",
  employeeId: "e-1",
};

function makeMocks() {
  const prisma = {
    company: {
      findUnique: jest.fn().mockResolvedValue({ id: "c-1", timezone: "Asia/Kolkata" }),
    },
    employee: {
      findFirst: jest.fn().mockResolvedValue({ id: "e-1", companyId: "c-1", employmentStatus: "active" }),
    },
    monitoringPolicy: {
      findUnique: jest.fn().mockResolvedValue({
        id: "mp-1",
        companyId: "c-1",
        enabled: true,
        workStart: "09:30",
        workEnd: "18:00",
        timezone: "Asia/Kolkata",
        idleThresholdMinutes: 10,
        cutoffGraceMinutes: 0,
        allowManualActivities: true,
        allowDesktopCollector: false,
        allowBrowserExtension: false,
        requireFieldPhoto: true,
        dataRetentionDays: 90,
      }),
      create: jest.fn(),
      update: jest.fn(),
    },
    attendanceRecord: {
      findUnique: jest.fn(),
      findMany: jest.fn().mockResolvedValue([]),
    },
    workSession: {
      findUnique: jest.fn(),
      findMany: jest.fn().mockResolvedValue([]),
      count: jest.fn().mockResolvedValue(0),
      create: jest.fn().mockImplementation(({ data }) => Promise.resolve({ id: "ws-1", ...data })),
      update: jest.fn().mockImplementation(({ where, data }) => Promise.resolve({ id: where.id, ...data })),
      updateMany: jest.fn().mockResolvedValue({ count: 1 }),
    },
    workActivity: {
      findMany: jest.fn().mockResolvedValue([]),
      findFirst: jest.fn(),
      create: jest.fn().mockImplementation(({ data }) => Promise.resolve({ id: "wa-1", ...data })),
      update: jest.fn().mockImplementation(({ where, data }) => Promise.resolve({ id: where.id, ...data })),
    },
    workBreak: {
      findMany: jest.fn().mockResolvedValue([]),
      findFirst: jest.fn(),
      create: jest.fn().mockImplementation(({ data }) => Promise.resolve({ id: "wb-1", ...data })),
      update: jest.fn().mockImplementation(({ where, data }) => Promise.resolve({ id: where.id, ...data })),
    },
    workIdleInterval: {
      findMany: jest.fn().mockResolvedValue([]),
      findFirst: jest.fn(),
      update: jest.fn().mockImplementation(({ where, data }) => Promise.resolve({ id: where.id, ...data })),
    },
    workTask: {
      findMany: jest.fn().mockResolvedValue([]),
      findFirst: jest.fn(),
      count: jest.fn().mockResolvedValue(0),
      create: jest.fn().mockImplementation(({ data }) => Promise.resolve({ id: "wt-1", ...data })),
      update: jest.fn().mockImplementation(({ where, data }) => Promise.resolve({ id: where.id, ...data })),
    },
    taskTimeEntry: {
      findMany: jest.fn().mockResolvedValue([]),
      findFirst: jest.fn(),
      create: jest.fn().mockImplementation(({ data }) => Promise.resolve({ id: "tte-1", ...data })),
      update: jest.fn().mockImplementation(({ where, data }) => Promise.resolve({ id: where.id, ...data })),
    },
    deviceRegistration: {
      findMany: jest.fn().mockResolvedValue([]),
      findFirst: jest.fn(),
      findUnique: jest.fn(),
      create: jest.fn().mockImplementation(({ data }) => Promise.resolve({ id: "dev-1", ...data })),
      update: jest.fn().mockImplementation(({ where, data }) => Promise.resolve({ id: where.id, ...data })),
    },
    applicationRule: {
      findMany: jest.fn().mockResolvedValue([]),
      upsert: jest.fn().mockImplementation(({ create }) => Promise.resolve({ id: "ar-1", ...create })),
    },
    applicationUsage: {
      findMany: jest.fn().mockResolvedValue([]),
      create: jest.fn().mockImplementation(({ data }) => Promise.resolve({ id: "au-1", ...data })),
    },
    overtimeRequest: {
      findMany: jest.fn().mockResolvedValue([]),
      findFirst: jest.fn(),
      count: jest.fn().mockResolvedValue(0),
      create: jest.fn().mockImplementation(({ data }) => Promise.resolve({ id: "ot-1", ...data })),
      update: jest.fn().mockImplementation(({ where, data }) => Promise.resolve({ id: where.id, ...data })),
    },
    fieldVisit: {
      findMany: jest.fn().mockResolvedValue([]),
    },
  };
  const audit = { log: jest.fn().mockResolvedValue(undefined) };
  const svc = new WorkTrackerService(prisma as never, audit as never);
  return { svc, prisma, audit };
}

describe("WorkTrackerService (Phase 1)", () => {
  it("starts a work session on check-in before cutoff", async () => {
    const { svc, prisma } = makeMocks();
    // 09:30 IST = 04:00 UTC
    const checkInAt = new Date("2026-12-30T04:00:00.000Z");
    prisma.workSession.findUnique.mockResolvedValue(null);

    const session = await svc.startSessionForCheckIn("c-1", "e-1", "att-1", "2026-12-30", checkInAt);
    expect(session).toBeTruthy();
    expect(session?.status).toBe("active");
    expect(session?.isTrackingEnabled).toBe(true);
    expect(prisma.workSession.create).toHaveBeenCalledTimes(1);
  });

  it("does not start a work session when monitoring policy is disabled", async () => {
    const { svc, prisma } = makeMocks();
    prisma.monitoringPolicy.findUnique.mockResolvedValue({
      id: "mp-1",
      companyId: "c-1",
      enabled: false,
      workStart: "09:30",
      workEnd: "18:00",
      timezone: "Asia/Kolkata",
      cutoffGraceMinutes: 0,
    });

    const session = await svc.startSessionForCheckIn(
      "c-1",
      "e-1",
      "att-1",
      "2026-12-30",
      new Date("2026-12-30T04:00:00.000Z"),
    );
    expect(session).toBeNull();
    expect(prisma.workSession.create).not.toHaveBeenCalled();
  });

  it("stops the work session immediately on check-out", async () => {
    const { svc, prisma } = makeMocks();
    const checkOutAt = new Date("2026-12-30T12:00:00.000Z");
    prisma.workSession.findUnique.mockResolvedValue({
      id: "ws-1",
      status: "active",
      endedAt: null,
      isTrackingEnabled: true,
    });

    const stopped = await svc.stopSessionForCheckOut("c-1", "e-1", "2026-12-30", checkOutAt);
    expect(stopped?.status).toBe("completed");
    expect(stopped?.stopReason).toBe("checkout");
    expect(stopped?.isTrackingEnabled).toBe(false);
    expect(stopped?.endedAt).toEqual(checkOutAt);
  });

  it("rejects heartbeat after session is stopped or past cutoff", async () => {
    const { svc, prisma } = makeMocks();
    prisma.workSession.findUnique.mockResolvedValue({
      id: "ws-1",
      status: "completed",
      endedAt: new Date("2026-12-30T12:00:00.000Z"),
      expectedEndAt: new Date("2026-12-30T12:30:00.000Z"),
      isTrackingEnabled: false,
    });

    await expect(svc.heartbeat(empUser, { activeDeltaMinutes: 1, idleDeltaMinutes: 0 })).rejects.toThrow(
      ConflictException,
    );
  });

  it("autoStopAtCutoff stops expired active sessions with cutoff reason", async () => {
    const { svc, prisma } = makeMocks();
    const expectedEndAt = new Date("2026-12-30T12:30:00.000Z");
    prisma.workSession.findMany.mockResolvedValue([{ id: "ws-1", expectedEndAt }]);

    const res = await svc.autoStopAtCutoff();
    expect(res).toEqual({ stopped: 1 });
    expect(prisma.workSession.update).toHaveBeenCalledWith({
      where: { id: "ws-1" },
      data: {
        status: "stopped",
        stopReason: "cutoff",
        endedAt: expectedEndAt,
        isTrackingEnabled: false,
      },
    });
  });

  it("marks session as interrupted when stop reason is interrupted", async () => {
    const { svc, prisma } = makeMocks();
    prisma.workSession.findUnique.mockResolvedValue({
      id: "ws-1",
      status: "active",
      endedAt: null,
      isTrackingEnabled: true,
      notes: null,
    });

    const res = await svc.stopSession(empUser, { reason: "interrupted", notes: "Laptop shutdown" });
    expect(res.status).toBe("interrupted");
    expect(res.stopReason).toBe("interrupted");
    expect(res.isTrackingEnabled).toBe(false);
  });

  it("records a manual missed activity and marks it as manual submission", async () => {
    const { svc, prisma } = makeMocks();
    const sessionStart = new Date(Date.now() - 3 * 3600_000);
    const sessionEnd = new Date(Date.now() + 3 * 3600_000);
    prisma.workSession.findUnique.mockResolvedValue({
      id: "ws-1",
      employeeId: "e-1",
      status: "active",
      startedAt: sessionStart,
      expectedEndAt: sessionEnd,
      endedAt: null,
      isTrackingEnabled: true,
    });
    prisma.workActivity.findMany.mockResolvedValue([]);

    const actStart = new Date(Date.now() - 2 * 3600_000);
    const actEnd = new Date(Date.now() - 1 * 3600_000);
    const created = await svc.createActivity(empUser, {
      mode: "manual",
      category: "client_call",
      description: "Client requirement discussion",
      startedAt: actStart.toISOString(),
      endedAt: actEnd.toISOString(),
    });
    expect(created.isManualSubmission).toBe(true);
    expect(created.durationMinutes).toBe(60);
    expect(created.category).toBe("client_call");
  });

  it("prevents overlapping work activity entries", async () => {
    const { svc, prisma } = makeMocks();
    const sessionStart = new Date(Date.now() - 3 * 3600_000);
    const sessionEnd = new Date(Date.now() + 3 * 3600_000);
    prisma.workSession.findUnique.mockResolvedValue({
      id: "ws-1",
      employeeId: "e-1",
      status: "active",
      startedAt: sessionStart,
      expectedEndAt: sessionEnd,
      endedAt: null,
      isTrackingEnabled: true,
    });
    prisma.workActivity.findMany.mockResolvedValue([
      {
        id: "wa-existing",
        startedAt: new Date(Date.now() - 2 * 3600_000),
        endedAt: new Date(Date.now() - 1 * 3600_000),
      },
    ]);

    await expect(
      svc.createActivity(empUser, {
        mode: "manual",
        category: "document_reading_review",
        description: "Reading spec",
        startedAt: new Date(Date.now() - 90 * 60_000).toISOString(),
        endedAt: new Date(Date.now() - 30 * 60_000).toISOString(),
      }),
    ).rejects.toThrow(ConflictException);
  });

  it("starts and ends a break and increments breakMinutes", async () => {
    const { svc, prisma } = makeMocks();
    const sessionStart = new Date(Date.now() - 2 * 3600_000);
    const sessionEnd = new Date(Date.now() + 4 * 3600_000);
    prisma.workSession.findUnique.mockResolvedValue({
      id: "ws-1",
      employeeId: "e-1",
      status: "active",
      startedAt: sessionStart,
      expectedEndAt: sessionEnd,
      endedAt: null,
      isTrackingEnabled: true,
    });
    prisma.workBreak.findFirst.mockResolvedValue(null);

    const started = await svc.startBreak(empUser, { category: "lunch", note: "Lunch break" });
    expect(started.category).toBe("lunch");
    expect(prisma.workSession.updateMany).toHaveBeenCalledWith({
      where: { id: "ws-1", status: "active", endedAt: null },
      data: { status: "on_break" },
    });

    prisma.workBreak.findFirst.mockResolvedValue({
      id: "wb-1",
      startedAt: new Date(Date.now() - 30 * 60_000),
      endedAt: null,
    });
    const ended = await svc.endBreak(empUser);
    expect(ended.durationMinutes).toBeGreaterThanOrEqual(29);
    expect(prisma.workSession.update).toHaveBeenLastCalledWith(
      expect.objectContaining({
        where: { id: "ws-1" },
        data: expect.objectContaining({ status: "active" }),
      }),
    );
  });

  it("classifies an idle interval without converting all idle to breaks", async () => {
    const { svc, prisma } = makeMocks();
    prisma.workIdleInterval.findFirst.mockResolvedValue({
      id: "wi-1",
      classification: "unclassified",
      note: null,
    });

    const updated = await svc.classifyIdle(empUser, "wi-1", {
      classification: "offline_work",
      note: "Reading physical contract",
    });
    expect(updated.classification).toBe("offline_work");
  });

  it("prevents starting a second task timer while another task timer is active", async () => {
    const { svc, prisma } = makeMocks();
    prisma.workSession.findUnique.mockResolvedValue({
      id: "ws-1",
      employeeId: "e-1",
      status: "active",
      startedAt: new Date(Date.now() - 3600_000),
      expectedEndAt: new Date(Date.now() + 3600_000),
      endedAt: null,
      isTrackingEnabled: true,
    });
    prisma.workTask.findFirst.mockResolvedValue({
      id: "wt-2",
      companyId: "c-1",
      assignedToId: "e-1",
      status: "todo",
      startedAt: null,
    });
    prisma.taskTimeEntry.findFirst.mockResolvedValue({ id: "tte-open", taskId: "wt-1", endedAt: null });

    await expect(svc.startTask(empUser, "wt-2")).rejects.toThrow(ConflictException);
  });

  it("completes a task and allows HR/MD review approval", async () => {
    const { svc, prisma, audit } = makeMocks();
    prisma.workTask.findFirst.mockResolvedValue({
      id: "wt-1",
      companyId: "c-1",
      assignedToId: "e-1",
      status: "in_progress",
    });
    prisma.taskTimeEntry.findFirst.mockResolvedValue({
      id: "tte-1",
      startedAt: new Date(Date.now() - 45 * 60_000),
      endedAt: null,
    });

    const completed = await svc.completeTask(empUser, "wt-1", {
      progressNotes: "Finished API",
      deliverableUrl: "https://example.com/pr/1",
    });
    expect(completed.status).toBe("in_review");

    prisma.workTask.findFirst.mockResolvedValue({
      id: "wt-1",
      companyId: "c-1",
      assignedToId: "e-1",
      status: "in_review",
    });
    const hrUser: RequestUser = { userId: "u-hr", companyId: "c-1", role: "hr", email: "hr@example.com", employeeId: "e-hr" };
    const approved = await svc.reviewTask(hrUser, "wt-1", { decision: "approved", reviewNote: "Looks good" });
    expect(approved.status).toBe("approved");
    expect(audit.log).toHaveBeenCalledWith(expect.objectContaining({ action: "work_tracker.task_approved" }));
  });

  it("registers a device with hashed token and allows revocation", async () => {
    const { svc, prisma } = makeMocks();
    const res = await svc.registerDevice(empUser, { deviceName: "Work Laptop", platform: "windows" });
    expect(res.token).toHaveLength(64);
    expect(prisma.deviceRegistration.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          tokenHash: expect.not.stringMatching(res.token),
        }),
      }),
    );

    prisma.deviceRegistration.findFirst.mockResolvedValue({ id: "dev-1", employeeId: "e-1" });
    const revoked = await svc.revokeDevice(empUser, "dev-1");
    expect(revoked.status).toBe("revoked");
  });

  it("redacts personal/restricted apps and stores only work apps during active session", async () => {
    const { svc, prisma } = makeMocks();
    prisma.monitoringPolicy.findUnique.mockResolvedValue({
      id: "mp-1",
      companyId: "c-1",
      enabled: true,
      workStart: "09:30",
      workEnd: "18:00",
      timezone: "Asia/Kolkata",
      allowDesktopCollector: true,
      allowBrowserExtension: true,
    });
    prisma.deviceRegistration.findUnique.mockResolvedValue({
      id: "dev-1",
      companyId: "c-1",
      employeeId: "e-1",
      platform: "windows",
      status: "active",
    });
    const sessionStart = new Date(Date.now() - 2 * 3600_000);
    const sessionEnd = new Date(Date.now() + 3 * 3600_000);
    prisma.workSession.findUnique.mockResolvedValue({
      id: "ws-1",
      startedAt: sessionStart,
      expectedEndAt: sessionEnd,
      endedAt: null,
      isTrackingEnabled: true,
    });
    prisma.applicationRule.findMany.mockResolvedValue([
      { pattern: "code.exe", displayName: "VS Code", classification: "work" },
      { pattern: "whatsapp.exe", displayName: "WhatsApp", classification: "personal" },
    ]);

    const res = await svc.ingestCollectorUsage("raw-token", {
      source: "desktop_agent",
      items: [
        {
          appOrDomain: "Code.exe",
          startedAt: new Date(Date.now() - 30 * 60_000).toISOString(),
          endedAt: new Date(Date.now() - 10 * 60_000).toISOString(),
          idleMinutes: 0,
        },
        {
          appOrDomain: "WhatsApp.exe",
          startedAt: new Date(Date.now() - 10 * 60_000).toISOString(),
          endedAt: new Date(Date.now() - 5 * 60_000).toISOString(),
          idleMinutes: 0,
        },
      ],
    });
    expect(res).toEqual({ stored: 1, redacted: 1 });
    expect(prisma.applicationUsage.create).toHaveBeenCalledTimes(1);
  });

  it("creates overtime request isolated from payroll and allows HR decision", async () => {
    const { svc, prisma, audit } = makeMocks();
    const start = new Date("2026-12-30T13:00:00.000Z");
    const end = new Date("2026-12-30T14:30:00.000Z");

    const created = await svc.createOvertimeRequest(empUser, {
      startedAt: start.toISOString(),
      endedAt: end.toISOString(),
      type: "unplanned_client",
      reason: "Urgent production hotfix",
    });
    expect(created.durationMinutes).toBe(90);
    expect(created.payableApproved).toBe(false);

    prisma.overtimeRequest.findFirst.mockResolvedValue({
      id: "ot-1",
      companyId: "c-1",
      employeeId: "e-1",
      status: "pending",
    });
    const hrUser: RequestUser = { userId: "u-hr", companyId: "c-1", role: "hr", email: "hr@example.com", employeeId: "e-hr" };
    const decided = await svc.decideOvertimeRequest(hrUser, "ot-1", {
      decision: "approved",
      payableApproved: false,
      decisionNote: "Approved as comp-off",
    });
    expect(decided.status).toBe("approved");
    expect(decided.payableApproved).toBe(false);
    expect(audit.log).toHaveBeenCalledWith(expect.objectContaining({ action: "work_tracker.overtime_approved" }));
  });

  it("blocks an employee from viewing another employee's timeline without permission", async () => {
    const { svc, prisma } = makeMocks();
    prisma.employee.findFirst.mockResolvedValue({
      id: "e-other",
      managerId: "e-mgr",
      department: { headEmployeeId: "e-head" },
    });

    await expect(svc.employeeTimeline(empUser, "e-other", "2026-12-30")).rejects.toThrow(ForbiddenException);
  });

  it("blocks starting a live activity while on break, auto-ends live activity on break start, and prevents concurrent break race", async () => {
    const { svc, prisma } = makeMocks();
    const sessionStart = new Date(Date.now() - 2 * 3600_000);
    const sessionEnd = new Date(Date.now() + 3 * 3600_000);

    // 1. Break followed by live activity -> rejected
    prisma.workSession.findUnique.mockResolvedValue({
      id: "ws-1",
      employeeId: "e-1",
      status: "on_break",
      startedAt: sessionStart,
      expectedEndAt: sessionEnd,
      endedAt: null,
      isTrackingEnabled: true,
    });
    await expect(
      svc.createActivity(empUser, {
        mode: "live",
        category: "development_programming",
        description: "Coding while on break",
      }),
    ).rejects.toThrow(ConflictException);

    // 2. Live activity followed by break start -> safely ends live activity & starts break
    prisma.workSession.findUnique.mockResolvedValue({
      id: "ws-1",
      employeeId: "e-1",
      status: "active",
      startedAt: sessionStart,
      expectedEndAt: sessionEnd,
      endedAt: null,
      isTrackingEnabled: true,
    });
    prisma.workSession.updateMany.mockResolvedValue({ count: 1 });
    prisma.workBreak.findFirst.mockResolvedValue(null);
    prisma.workActivity.findFirst.mockResolvedValue({
      id: "wa-open",
      startedAt: new Date(Date.now() - 20 * 60_000),
      endedAt: null,
    });

    const brk = await svc.startBreak(empUser, { category: "tea" });
    expect(brk.category).toBe("tea");
    expect(prisma.workActivity.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: "wa-open" },
        data: expect.objectContaining({ endedAt: expect.any(Date) }),
      }),
    );

    // 3. Concurrent break start when atomic updateMany sees count === 0 -> rejected
    prisma.workSession.updateMany.mockResolvedValue({ count: 0 });
    await expect(svc.startBreak(empUser, { category: "lunch" })).rejects.toThrow(ConflictException);
  });

  it("closes open activities and breaks on checkout", async () => {
    const { svc, prisma } = makeMocks();
    const checkOutAt = new Date("2026-12-30T12:00:00.000Z");
    prisma.workSession.findUnique.mockResolvedValue({
      id: "ws-1",
      status: "on_break",
      endedAt: null,
      isTrackingEnabled: true,
    });
    prisma.workActivity.findMany.mockResolvedValue([
      { id: "wa-1", startedAt: new Date("2026-12-30T10:00:00.000Z"), endedAt: null },
    ]);
    prisma.workBreak.findMany.mockResolvedValue([
      { id: "wb-1", startedAt: new Date("2026-12-30T11:45:00.000Z"), endedAt: null },
    ]);

    const res = await svc.stopSessionForCheckOut("c-1", "e-1", "2026-12-30", checkOutAt);
    expect(res?.status).toBe("completed");
    expect(prisma.workActivity.update).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: "wa-1" } }),
    );
    expect(prisma.workBreak.update).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: "wb-1" } }),
    );
  });

  it("converts policy local times accurately for Asia/Kolkata and DST timezone America/New_York", () => {
    // Asia/Kolkata is always UTC+05:30 -> 09:30 IST = 04:00 UTC
    expect(zonedLocalToIso("2026-12-30", "09:30", "Asia/Kolkata")).toBe("2026-12-30T04:00:00.000Z");
    // America/New_York winter (EST, UTC-05:00) -> 09:30 EST = 14:30 UTC
    expect(zonedLocalToIso("2026-01-15", "09:30", "America/New_York")).toBe("2026-01-15T14:30:00.000Z");
    // America/New_York summer (EDT, UTC-04:00) -> 09:30 EDT = 13:30 UTC
    expect(zonedLocalToIso("2026-07-15", "09:30", "America/New_York")).toBe("2026-07-15T13:30:00.000Z");
  });
});
