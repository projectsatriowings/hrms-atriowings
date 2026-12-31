"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  Activity,
  AlertTriangle,
  CalendarDays,
  CalendarOff,
  CalendarPlus,
  Clock,
  FileText,
  Inbox,
  LogOut,
  Plus,
  Receipt,
  Sparkles,
  Upload,
  UserCheck,
  UserX,
  Users,
  Wallet,
} from "lucide-react";
import { decideLeaveSchema } from "@hrms/shared";
import { apiGet, apiPost, ApiError } from "@/lib/api";
import { useAuth } from "@/context/AuthContext";
import { useToast } from "@/components/ui/Toast";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Badge, StatusBadge } from "@/components/ui/Badge";
import { StatCard } from "@/components/ui/StatCard";
import { CircleAction } from "@/components/ui/CircleAction";
import { HatchedProgress } from "@/components/ui/HatchedProgress";
import { Dialog } from "@/components/ui/Dialog";
import { Textarea } from "@/components/ui/Textarea";
import { EmptyState } from "@/components/ui/EmptyState";
import { PageSkeleton, Skeleton } from "@/components/ui/Skeleton";
import { formatDate, formatDateTime, formatINR, greetingInTZ, monthLabel, prettify, DEFAULT_TZ } from "@/lib/format";

interface DashboardData {
  headcount: { active: number; onNotice: number } | null;
  today: {
    present: number;
    halfDay: number;
    absent: number;
    onLeave: number;
    late: number;
    missingCheckout: number;
    weeklyOff: number;
  } | null;
  pendingLeaves: number;
  exceptions: Array<{ kind: string; label: string; count: number; link: string }>;
  payroll: { year: number; month: number; status: string; headcount: number; total: number } | null;
  pendingPayroll?: { year: number; month: number; status: string; headcount: number } | null;
  outstandingInvoices: { count: number; total: number } | null;
  recentActivity: Array<{ action: string; entityType: string; at: string }>;
  my?: {
    today: { status: string; checkInAt: string | null; checkOutAt: string | null } | null;
    weeklyOff: boolean;
    leaveBalance: number;
    pendingLeaves: number;
    notifications?: Array<{
      id: string;
      kind: "wfh" | "leave" | "payslip";
      title: string;
      detail?: string;
      status: string;
      link: string;
      at: string;
    }>;
  };
}

interface PendingLeave {
  id: string;
  employee: { fullName: string; employeeCode: string; department: { name: string } | null };
  leaveType: { code: string; name: string };
  fromDate: string;
  toDate: string;
  days: number;
  reason: string;
}

interface InboxResponse {
  data: PendingLeave[];
  total: number;
}

interface WorkTrackerSummary {
  checkedInCount: number;
  activeSessionsCount: number;
  manualActivitiesCount: number;
  fieldVisitsCount: number;
  pendingOvertimeCount: number;
}

function errMsg(e: unknown, fallback: string): string {
  return e instanceof ApiError ? e.message : fallback;
}

export default function DashboardPage() {
  const { user } = useAuth();
  const { toast } = useToast();
  const tz = user?.companyTimezone || DEFAULT_TZ;
  // The pending-leave endpoint is hr/md-only — employees must not call it at all.
  const canApprove = user?.role === "hr" || user?.role === "md";

  const [data, setData] = useState<DashboardData | null>(null);
  const [wtSummary, setWtSummary] = useState<WorkTrackerSummary | null>(null);
  const [inbox, setInbox] = useState<PendingLeave[]>([]);
  const [inboxTotal, setInboxTotal] = useState(0);
  const [inboxLoading, setInboxLoading] = useState(true);
  const [decideTarget, setDecideTarget] = useState<{
    leave: PendingLeave;
    decision: "approved" | "rejected";
  } | null>(null);
  const [comment, setComment] = useState("");
  const [deciding, setDeciding] = useState(false);

  const loadDashboard = useCallback(async () => {
    try {
      const d = await apiGet<DashboardData>("/dashboard");
      setData(d);
    } catch (e) {
      toast(errMsg(e, "Failed to load dashboard"), "error");
    }
  }, [toast]);

  const loadWorkTracker = useCallback(async () => {
    try {
      const rep = await apiGet<{ summary: WorkTrackerSummary }>("/work-tracker/reports");
      setWtSummary(rep.summary ?? null);
    } catch {
      /* non-fatal */
    }
  }, []);

  const loadInbox = useCallback(async () => {
    setInboxLoading(true);
    try {
      const r = await apiGet<InboxResponse>("/leave/requests/pending", { pageSize: 5 });
      setInbox(r.data ?? []);
      setInboxTotal(r.total ?? 0);
    } catch (e) {
      toast(errMsg(e, "Failed to load leave inbox"), "error");
    } finally {
      setInboxLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    loadDashboard();
    if (canApprove) {
      loadInbox();
      loadWorkTracker();
    } else setInboxLoading(false);
  }, [loadDashboard, loadInbox, loadWorkTracker, canApprove]);

  const decide = async () => {
    if (!decideTarget) return;
    setDeciding(true);
    try {
      const body = decideLeaveSchema.parse({
        decision: decideTarget.decision,
        comment: comment.trim() ? comment.trim() : undefined,
      });
      await apiPost(`/leave/requests/${decideTarget.leave.id}/decide`, body);
      toast(
        `Leave request ${decideTarget.decision === "approved" ? "approved" : "rejected"} for ${decideTarget.leave.employee.fullName}`,
        "success",
      );
      setDecideTarget(null);
      setComment("");
      await Promise.all([loadInbox(), loadDashboard()]);
    } catch (e) {
      toast(errMsg(e, "Failed to update leave request"), "error");
    } finally {
      setDeciding(false);
    }
  };

  if (!data) return <PageSkeleton />;

  const firstName = user?.employeeName ? user.employeeName.split(" ")[0] : null;
  const dateLine = new Intl.DateTimeFormat("en-IN", {
    timeZone: tz,
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
  }).format(new Date());

  const myToday = data.my?.today ?? null;
  const myStatusLabel = myToday
    ? prettify(myToday.status)
    : data.my?.weeklyOff
      ? "Weekly off"
      : "Not checked in";
  const myCheckInLabel = myToday?.checkInAt
    ? new Intl.DateTimeFormat("en-IN", { timeZone: tz, hour: "2-digit", minute: "2-digit" }).format(
        new Date(myToday.checkInAt),
      )
    : "—";

  const summaryParts =
    canApprove && data.today
      ? [
          `${data.today.present} present`,
          `${data.today.onLeave} on leave`,
          `${data.today.absent} absent`,
          ...(data.pendingLeaves > 0
            ? [`${data.pendingLeaves} leave ${data.pendingLeaves === 1 ? "request" : "requests"} awaiting review`]
            : []),
        ]
      : [
          myToday?.checkInAt ? `Checked in at ${myCheckInLabel}` : myStatusLabel,
          ...(data.my && data.my.pendingLeaves > 0
            ? [`${data.my.pendingLeaves} pending leave ${data.my.pendingLeaves === 1 ? "request" : "requests"}`]
            : []),
        ];
  const summaryLine = summaryParts.join(" · ");

  // Crextio Hero progress metrics
  const activeCount = data.headcount?.active ?? 0;
  const presentCount = data.today?.present ?? 0;
  const onLeaveCount = data.today?.onLeave ?? 0;
  const absentCount = data.today?.absent ?? 0;
  const attendancePct = activeCount > 0 ? Math.round((presentCount / activeCount) * 100) : 0;
  const leavePct = activeCount > 0 ? Math.round((onLeaveCount / activeCount) * 100) : 0;
  const remainingWorkforce = Math.max(0, activeCount - presentCount - onLeaveCount);

  const myLeaveBalance = data.my?.leaveBalance ?? 0;
  const myPendingLeaves = data.my?.pendingLeaves ?? 0;
  const myCheckInDone = Boolean(myToday?.checkInAt);
  const myCheckOutDone = Boolean(myToday?.checkOutAt);
  const myShiftPct = myCheckOutDone ? 100 : myCheckInDone ? 60 : data.my?.weeklyOff ? 100 : 0;

  const stats =
    canApprove && data.headcount && data.today
      ? [
          {
            label: "Active employees",
            value: data.headcount.active,
            href: "/employees",
            icon: Users,
            sub: data.headcount.onNotice ? `${data.headcount.onNotice} on notice` : undefined,
          },
          { label: "Present today", value: data.today.present, href: "/attendance", icon: UserCheck },
          { label: "Absent", value: data.today.absent, href: "/attendance", icon: UserX },
          { label: "On leave", value: data.today.onLeave, href: "/attendance", icon: CalendarOff },
          { label: "Missing check-outs", value: data.today.missingCheckout, href: "/attendance", icon: LogOut },
          { label: "Pending leaves", value: data.pendingLeaves, href: "/leave/approvals", icon: Inbox },
        ]
      : [
          { label: "Today's status", value: myStatusLabel, href: "/attendance", icon: UserCheck },
          { label: "Check-in time", value: myCheckInLabel, href: "/attendance", icon: Clock },
          {
            label: "Leave balance",
            value: myLeaveBalance,
            href: "/leave/balances",
            icon: CalendarDays,
            sub: "days available",
          },
          { label: "Pending leaves", value: myPendingLeaves, href: "/leave/my", icon: Inbox },
        ];

  const quickActions = canApprove
    ? [
        { label: "Add employee", href: "/employees/new", icon: Plus },
        { label: "Import employees", href: "/employees/import", icon: Upload },
        { label: "New payroll period", href: "/payroll", icon: Wallet },
        { label: "Apply leave", href: "/leave/apply", icon: CalendarPlus },
      ]
    : [
        { label: "My attendance", href: "/attendance", icon: Clock },
        { label: "Apply leave", href: "/leave/apply", icon: CalendarPlus },
        { label: "My leave", href: "/leave/my", icon: CalendarDays },
        { label: "My payslips", href: "/payroll/payslips", icon: Receipt },
      ];

  return (
    <div className="space-y-6">
      {/* Crextio Welcome Hero */}
      <Card className="animate-rise relative overflow-hidden p-6 sm:p-8">
        <div
          aria-hidden
          className="pointer-events-none absolute -right-12 -top-16 h-56 w-56 rounded-full bg-accent/25 blur-3xl"
        />
        <div className="relative flex flex-col gap-6 lg:flex-row lg:items-end lg:justify-between">
          <div className="min-w-0 space-y-2">
            <div className="inline-flex items-center gap-2 rounded-full border border-line bg-canvas-warm px-3 py-1 text-xs font-medium text-inksoft">
              <Sparkles className="h-3.5 w-3.5 text-accent-ink" />
              <span>{dateLine}</span>
            </div>
            <h1 className="text-3xl font-light tracking-tight text-ink sm:text-[40px] sm:leading-[1.12]">
              {greetingInTZ(tz)}{firstName ? `, ${firstName}` : ""}
            </h1>
            <p className="text-sm text-muted">{summaryLine}</p>
          </div>

          {/* Inline Crextio Pill Progress Strip & Minimal Numeric KPI Counters */}
          {canApprove && data.headcount && data.today ? (
            <div className="flex flex-col gap-4 sm:flex-row sm:items-end lg:gap-6">
              <div className="w-full space-y-2 sm:w-64">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-medium text-muted">Workforce pulse</span>
                  <span className="rounded-full bg-accent-soft px-2 py-0.5 text-[11px] font-semibold tabular-nums text-accent-ink">
                    {attendancePct}% present
                  </span>
                </div>
                <HatchedProgress
                  value={presentCount}
                  max={Math.max(1, activeCount)}
                  height="lg"
                  segments={[
                    { label: "Present", value: presentCount, tone: "accent" },
                    { label: "On leave", value: onLeaveCount, tone: "charcoal" },
                    { label: "Remaining", value: remainingWorkforce, tone: "hatched" },
                  ]}
                />
                <div className="flex flex-wrap items-center gap-3 text-[11px] text-muted">
                  <span className="inline-flex items-center gap-1.5">
                    <span className="h-2 w-2 rounded-full bg-accent" />
                    Present ({presentCount})
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="h-2 w-2 rounded-full bg-charcoal" />
                    Leave ({leavePct}%)
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="h-2 w-2 rounded-full bg-soft ring-1 ring-line" />
                    Absent ({absentCount})
                  </span>
                </div>
              </div>

              <div className="flex shrink-0 items-center gap-5 border-t border-line pt-3 sm:border-l sm:border-t-0 sm:pl-6 sm:pt-0">
                <div>
                  <p className="text-[11px] font-medium uppercase tracking-wide text-muted">Active</p>
                  <p className="text-3xl font-light tabular-nums tracking-tight text-ink">
                    {activeCount}
                  </p>
                </div>
                <div>
                  <p className="text-[11px] font-medium uppercase tracking-wide text-muted">Late</p>
                  <p className="text-3xl font-light tabular-nums tracking-tight text-ink">
                    {data.today.late}
                  </p>
                </div>
                <div>
                  <p className="text-[11px] font-medium uppercase tracking-wide text-muted">Reviews</p>
                  <p className="text-3xl font-light tabular-nums tracking-tight text-ink">
                    {data.pendingLeaves}
                  </p>
                </div>
              </div>
            </div>
          ) : (
            <div className="flex flex-col gap-4 sm:flex-row sm:items-end lg:gap-6">
              <div className="w-full space-y-2 sm:w-60">
                <HatchedProgress
                  value={myShiftPct}
                  max={100}
                  height="lg"
                  label="Today's shift progress"
                  showPercent
                />
                <p className="text-[11px] text-muted">
                  {myCheckOutDone
                    ? "Shift completed for today"
                    : myCheckInDone
                      ? `Checked in at ${myCheckInLabel}`
                      : data.my?.weeklyOff
                        ? "Scheduled weekly off"
                        : "Ready to check in"}
                </p>
              </div>
              <div className="flex shrink-0 items-center gap-5 border-t border-line pt-3 sm:border-l sm:border-t-0 sm:pl-6 sm:pt-0">
                <div>
                  <p className="text-[11px] font-medium uppercase tracking-wide text-muted">Leave bal</p>
                  <p className="text-3xl font-light tabular-nums tracking-tight text-ink">
                    {myLeaveBalance}
                  </p>
                </div>
                <div>
                  <p className="text-[11px] font-medium uppercase tracking-wide text-muted">Pending</p>
                  <p className="text-3xl font-light tabular-nums tracking-tight text-ink">
                    {myPendingLeaves}
                  </p>
                </div>
              </div>
            </div>
          )}
        </div>
      </Card>

      {/* Stat cards */}
      <div
        className={
          canApprove
            ? "animate-stagger grid grid-cols-2 gap-4 sm:grid-cols-3 xl:grid-cols-6"
            : "animate-stagger grid grid-cols-2 gap-4 lg:grid-cols-4"
        }
      >
        {stats.map((s, idx) => (
          <StatCard
            key={s.label}
            label={s.label}
            value={s.value}
            sub={s.sub}
            href={s.href}
            icon={s.icon}
            variant={idx === 0 ? "solid-blue" : idx === stats.length - 1 ? "charcoal" : "default"}
          />
        ))}
      </div>

      {/* Main 12-col Bento Grid */}
      <div className="grid gap-6 lg:grid-cols-12">
        {/* Left/Center column: Needs attention + Leave inbox (HR/MD) or Exceptions + Notifications (Employee) */}
        <div className={canApprove || data.exceptions.length > 0 ? "space-y-6 lg:col-span-8" : "space-y-6 lg:col-span-7"}>
          {(canApprove || data.exceptions.length > 0) && (
            <Card className="p-6">
              <div className="mb-4 flex items-center justify-between gap-3">
                <div>
                  <h2 className="text-lg font-medium tracking-tight text-ink">Needs attention</h2>
                  <p className="text-xs text-muted">
                    {canApprove
                      ? "Exceptions & pending leave requests requiring review"
                      : "Action items for your attendance"}
                  </p>
                </div>
                {canApprove && (
                  <CircleAction href="/leave/approvals" label="View all leave approvals" size="sm" />
                )}
              </div>

              {data.exceptions.length > 0 && (
                <div className="mb-5 space-y-2.5">
                  {data.exceptions.map((ex) => (
                    <Link
                      key={ex.kind}
                      href={ex.link}
                      className="flex items-center justify-between rounded-2xl border border-warning/30 bg-warning-soft px-4 py-3 text-sm transition-colors hover:bg-warning-soft/80"
                    >
                      <span className="flex items-center gap-2.5 font-medium text-warning">
                        <AlertTriangle className="h-4 w-4 shrink-0" />
                        {ex.label}
                      </span>
                      <Badge variant="amber">{ex.count}</Badge>
                    </Link>
                  ))}
                </div>
              )}

              {canApprove && (
                <>
                  <div className="mb-3 flex items-center justify-between">
                    <h3 className="text-sm font-semibold text-inksoft">Leave inbox</h3>
                    <Link
                      href="/leave/approvals"
                      className="text-xs font-medium text-accent-ink underline-offset-4 hover:underline"
                    >
                      View all approvals
                    </Link>
                  </div>

                  {inboxLoading ? (
                    <div className="space-y-2.5">
                      {Array.from({ length: 3 }).map((_, i) => (
                        <Skeleton key={i} className="h-16" />
                      ))}
                    </div>
                  ) : inbox.length === 0 ? (
                    <EmptyState
                      icon={Inbox}
                      title="Inbox clear"
                      description="No pending leave requests. New requests from your team will appear here."
                    />
                  ) : (
                    <div className="space-y-2.5">
                      {inbox.map((l) => (
                        <div
                          key={l.id}
                          className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-line bg-canvas-warm/60 px-4 py-3.5 transition-colors hover:bg-soft/60"
                        >
                          <div className="min-w-0">
                            <p className="text-sm font-medium text-ink">
                              {l.employee.fullName}{" "}
                              <span className="font-mono text-xs font-normal text-muted">
                                ({l.employee.employeeCode})
                              </span>
                            </p>
                            <p className="mt-0.5 text-xs text-muted">
                              {l.leaveType.name} · {formatDate(l.fromDate)} → {formatDate(l.toDate)} · {l.days}{" "}
                              {l.days === 1 ? "day" : "days"}
                              {l.employee.department ? ` · ${l.employee.department.name}` : ""}
                            </p>
                            {l.reason && (
                              <p className="mt-1 truncate text-xs text-muted">“{l.reason}”</p>
                            )}
                          </div>
                          <div className="flex shrink-0 gap-2">
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() => setDecideTarget({ leave: l, decision: "rejected" })}
                            >
                              Reject
                            </Button>
                            <Button
                              size="sm"
                              onClick={() => setDecideTarget({ leave: l, decision: "approved" })}
                            >
                              Approve
                            </Button>
                          </div>
                        </div>
                      ))}
                      {inboxTotal > inbox.length && (
                        <Link
                          href="/leave/approvals"
                          className="block pt-1.5 text-center text-sm font-medium text-accent-ink underline-offset-4 hover:underline"
                        >
                          + {inboxTotal - inbox.length} more pending
                        </Link>
                      )}
                    </div>
                  )}
                </>
              )}
            </Card>
          )}

          {/* Personal notifications (employee only) */}
          {!canApprove && (
            <Card className="p-6">
              <div className="mb-4 flex items-center justify-between">
                <div>
                  <h2 className="text-lg font-medium tracking-tight text-ink">My notifications</h2>
                  <p className="text-xs text-muted">Recent updates across leave, WFH, and payslips</p>
                </div>
                <CircleAction href="/leave/my" label="View my leave requests" size="sm" />
              </div>

              {(data.my?.notifications ?? []).length === 0 ? (
                <EmptyState
                  icon={Inbox}
                  title="No notifications yet"
                  description="Your leave, work-from-home, and payslip updates will appear here."
                />
              ) : (
                <ul className="divide-y divide-line">
                  {(data.my?.notifications ?? []).map((n) => (
                    <li key={n.id}>
                      <Link
                        href={n.link}
                        className="flex items-center justify-between gap-4 rounded-2xl px-3 py-3 text-sm transition-colors hover:bg-soft/70"
                      >
                        <div className="min-w-0">
                          <p className="font-medium text-ink">{n.title}</p>
                          {n.detail && (
                            <p className="mt-0.5 truncate text-xs text-muted">“{n.detail}”</p>
                          )}
                        </div>
                        <div className="flex shrink-0 items-center gap-3">
                          <StatusBadge status={n.status} />
                          <span className="hidden text-xs tabular-nums text-muted sm:inline">
                            {formatDateTime(n.at, tz)}
                          </span>
                        </div>
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          )}

          {/* Recent activity (hr/md only) */}
          {canApprove && (
            <Card className="p-6">
              <div className="mb-4 flex items-center justify-between">
                <div>
                  <h2 className="text-lg font-medium tracking-tight text-ink">Recent activity</h2>
                  <p className="text-xs text-muted">Latest updates across employees, leave, and payroll</p>
                </div>
                <CircleAction href="/reports" label="Open operational reports" size="sm" />
              </div>
              {data.recentActivity.length === 0 ? (
                <EmptyState
                  icon={FileText}
                  title="No recent activity"
                  description="Actions taken across the workspace will show up here."
                />
              ) : (
                <ul className="divide-y divide-line">
                  {data.recentActivity.map((a, i) => (
                    <li key={`${a.at}-${i}`} className="flex items-center justify-between gap-4 py-3 text-sm">
                      <p className="text-inksoft">
                        <span className="font-medium text-ink">{prettify(a.action)}</span>
                        <span className="text-muted"> · {prettify(a.entityType)}</span>
                      </p>
                      <p className="shrink-0 text-xs tabular-nums text-muted">
                        {formatDateTime(a.at, tz)}
                      </p>
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          )}
        </div>

        {/* Right column: Contrasting Dark Charcoal Bento Card + Outstanding Invoices */}
        <div
          className={
            canApprove || data.exceptions.length > 0
              ? "space-y-6 lg:col-span-4"
              : "space-y-6 lg:col-span-5"
          }
        >
          {/* Work Tracker summary (hr/md) */}
          {canApprove && (
            <Card className="p-6">
              <div className="mb-4 flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-accent-soft text-accent-ink">
                    <Activity className="h-4 w-4" />
                  </span>
                  <h2 className="text-base font-medium tracking-tight text-ink">Work Tracker</h2>
                </div>
                <CircleAction href="/work-tracker/team" label="View team work tracker" size="sm" />
              </div>
              {wtSummary ? (
                <div className="grid grid-cols-2 gap-3 text-sm">
                  <div className="rounded-2xl bg-soft/70 p-3">
                    <p className="text-xs text-muted">Active Sessions</p>
                    <p className="mt-1 text-xl font-light tabular-nums text-ink">{wtSummary.activeSessionsCount}</p>
                  </div>
                  <div className="rounded-2xl bg-soft/70 p-3">
                    <p className="text-xs text-muted">Activities / Visits</p>
                    <p className="mt-1 text-xl font-light tabular-nums text-ink">
                      {wtSummary.manualActivitiesCount} / {wtSummary.fieldVisitsCount}
                    </p>
                  </div>
                  <div className="rounded-2xl bg-soft/70 p-3">
                    <p className="text-xs text-muted">Checked In</p>
                    <p className="mt-1 text-base font-medium tabular-nums text-ink">{wtSummary.checkedInCount}</p>
                  </div>
                  <div className="rounded-2xl bg-soft/70 p-3">
                    <p className="text-xs text-muted">Extra Work (OT)</p>
                    <p className="mt-1 text-base font-medium tabular-nums text-ink">
                      {wtSummary.pendingOvertimeCount} pending
                    </p>
                  </div>
                </div>
              ) : (
                <p className="text-xs text-muted">Loading work tracker summary…</p>
              )}
            </Card>
          )}

          {/* Dark Charcoal Bento Card */}
          <Card variant="charcoal" className="p-6">
            {canApprove ? (
              <div className="space-y-5">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <p className="text-xs font-medium uppercase tracking-wider text-white/60">
                      Payroll summary
                    </p>
                    <h2 className="mt-1 text-lg font-medium text-white">
                      {data.payroll ? monthLabel(data.payroll.year, data.payroll.month) : "Payroll run"}
                    </h2>
                  </div>
                  <CircleAction href="/payroll" label="Open payroll" dark size="sm" />
                </div>

                {data.payroll ? (
                  <div className="space-y-3 rounded-2xl border border-white/10 bg-charcoal-soft p-4">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs text-white/70">
                        {data.payroll.headcount} employees included
                      </span>
                      <StatusBadge status={data.payroll.status} />
                    </div>
                    <p className="text-3xl font-light tabular-nums tracking-tight text-white">
                      {formatINR(data.payroll.total)}
                    </p>
                    <HatchedProgress
                      value={data.payroll.headcount}
                      max={Math.max(1, activeCount || data.payroll.headcount)}
                      label="Headcount coverage"
                      showPercent
                      dark
                      height="md"
                    />
                    {data.pendingPayroll && (
                      <div className="flex items-center justify-between gap-2 border-t border-white/10 pt-2.5 text-xs text-white/75">
                        <span>
                          Upcoming: {monthLabel(data.pendingPayroll.year, data.pendingPayroll.month)}
                        </span>
                        <StatusBadge status={data.pendingPayroll.status} />
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="rounded-2xl border border-white/10 bg-charcoal-soft p-4">
                    <p className="text-sm text-white/75">No payroll period created yet.</p>
                    <Link href="/payroll" className="mt-3 inline-block">
                      <Button variant="accent" size="sm">
                        New payroll period
                      </Button>
                    </Link>
                  </div>
                )}

                <div className="border-t border-white/10 pt-4">
                  <p className="mb-3 text-xs font-medium uppercase tracking-wider text-white/60">
                    Quick actions
                  </p>
                  <div className="grid grid-cols-2 gap-2.5">
                    {quickActions.map((a) => (
                      <Link
                        key={a.label}
                        href={a.href}
                        className="group flex flex-col justify-between gap-2 rounded-2xl border border-white/10 bg-charcoal-soft p-3.5 text-left transition-colors hover:border-accent-2/50 hover:bg-white/10"
                      >
                        <span className="inline-flex h-8 w-8 items-center justify-center rounded-full bg-white/10 text-accent-2 transition-colors group-hover:bg-accent group-hover:text-charcoal">
                          <a.icon className="h-4 w-4" />
                        </span>
                        <span className="text-xs font-medium text-white">{a.label}</span>
                      </Link>
                    ))}
                  </div>
                </div>
              </div>
            ) : (
              <div className="space-y-5">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <p className="text-xs font-medium uppercase tracking-wider text-white/60">
                      Quick actions
                    </p>
                    <h2 className="mt-1 text-lg font-medium text-white">Your shortcuts</h2>
                  </div>
                  <CircleAction href="/attendance" label="Open my attendance" dark size="sm" />
                </div>

                <div className="rounded-2xl border border-white/10 bg-charcoal-soft p-4">
                  <div className="flex items-center justify-between text-xs text-white/75">
                    <span>Today</span>
                    <span className="font-medium text-accent-2">{myStatusLabel}</span>
                  </div>
                  <p className="mt-2 text-2xl font-light tabular-nums text-white">
                    {myCheckInLabel === "—" ? "Not checked in" : `In at ${myCheckInLabel}`}
                  </p>
                  <HatchedProgress
                    value={myShiftPct}
                    max={100}
                    dark
                    height="sm"
                    className="mt-3"
                  />
                </div>

                <div className="grid grid-cols-2 gap-2.5">
                  {quickActions.map((a) => (
                    <Link
                      key={a.label}
                      href={a.href}
                      className="group flex flex-col justify-between gap-2 rounded-2xl border border-white/10 bg-charcoal-soft p-3.5 text-left transition-colors hover:border-accent-2/50 hover:bg-white/10"
                    >
                      <span className="inline-flex h-8 w-8 items-center justify-center rounded-full bg-white/10 text-accent-2 transition-colors group-hover:bg-accent group-hover:text-charcoal">
                        <a.icon className="h-4 w-4" />
                      </span>
                      <span className="text-xs font-medium text-white">{a.label}</span>
                    </Link>
                  ))}
                </div>
              </div>
            )}
          </Card>

          {data.outstandingInvoices && (
            <Card className="p-6">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="text-xs font-medium uppercase tracking-wider text-muted">
                    Billing
                  </p>
                  <h2 className="mt-1 text-lg font-medium tracking-tight text-ink">
                    Outstanding invoices
                  </h2>
                </div>
                <CircleAction href="/billing/invoices" label="View outstanding invoices" size="sm" />
              </div>

              <Link href="/billing/invoices" className="mt-4 block">
                <p className="text-3xl font-light tabular-nums tracking-tight text-ink">
                  {formatINR(data.outstandingInvoices.total)}
                </p>
                <div className="mt-3 flex items-center justify-between gap-2">
                  <span className="rounded-full bg-accent-soft px-3 py-1 text-xs font-medium text-accent-ink">
                    {data.outstandingInvoices.count} unpaid{" "}
                    {data.outstandingInvoices.count === 1 ? "invoice" : "invoices"}
                  </span>
                  <span className="text-xs font-medium text-ink underline-offset-4 hover:underline">
                    Review →
                  </span>
                </div>
              </Link>
            </Card>
          )}
        </div>
      </div>

      {/* Approve / reject dialog */}
      <Dialog
        open={!!decideTarget}
        onClose={() => {
          setDecideTarget(null);
          setComment("");
        }}
        title={decideTarget?.decision === "approved" ? "Approve leave request" : "Reject leave request"}
        description={
          decideTarget
            ? `${decideTarget.leave.employee.fullName} · ${decideTarget.leave.leaveType.name} · ${formatDate(decideTarget.leave.fromDate)} → ${formatDate(decideTarget.leave.toDate)}`
            : undefined
        }
        footer={
          <>
            <Button
              variant="outline"
              onClick={() => {
                setDecideTarget(null);
                setComment("");
              }}
            >
              Cancel
            </Button>
            <Button
              variant={decideTarget?.decision === "approved" ? "primary" : "destructive"}
              loading={deciding}
              onClick={decide}
            >
              {decideTarget?.decision === "approved" ? "Approve" : "Reject"}
            </Button>
          </>
        }
      >
        <label className="block text-sm font-medium text-inksoft">
          Comment <span className="font-normal text-faint">(optional)</span>
        </label>
        <Textarea
          className="mt-1.5"
          placeholder="Add a note for the employee…"
          value={comment}
          onChange={(e) => setComment(e.target.value)}
          maxLength={500}
        />
      </Dialog>
    </div>
  );
}
