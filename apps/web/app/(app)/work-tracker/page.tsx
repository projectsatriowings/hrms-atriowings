"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  WORK_ACTIVITY_LABELS,
  WORK_BREAK_LABELS,
  type OvertimeType,
  type WorkActivityCategory,
  type WorkBreakCategory,
} from "@hrms/shared";
import { Activity, Clock, Coffee, Laptop, PauseCircle, PlayCircle, Plus, Power, RefreshCw, ShieldCheck, Square, Trash2 } from "lucide-react";
import { apiBase, ApiError, apiGet, apiPost } from "@/lib/api";
import { DEFAULT_TZ, formatDate, formatMinutes, formatPolicyTime, formatTime, prettify } from "@/lib/format";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Dialog } from "@/components/ui/Dialog";
import { EmptyState } from "@/components/ui/EmptyState";
import { FormField } from "@/components/ui/FormField";
import { Input } from "@/components/ui/Input";
import { PageHeader } from "@/components/ui/PageHeader";
import { PageSkeleton } from "@/components/ui/Skeleton";
import { Select } from "@/components/ui/Select";
import { StatCard } from "@/components/ui/StatCard";
import { Table } from "@/components/ui/Table";
import { Textarea } from "@/components/ui/Textarea";
import { useToast } from "@/components/ui/Toast";

interface WorkSessionRecord {
  id: string;
  workDate: string;
  status: "active" | "on_break" | "stopped" | "interrupted" | "completed";
  startedAt: string;
  expectedEndAt: string;
  endedAt: string | null;
  stopReason: "checkout" | "cutoff" | "manual" | "interrupted" | null;
  lastHeartbeatAt: string | null;
  activeMinutes: number;
  idleMinutes: number;
  breakMinutes: number;
  isTrackingEnabled: boolean;
}

interface WorkActivityRecord {
  id: string;
  source: "manual" | "desktop_agent" | "browser_extension";
  category: WorkActivityCategory;
  description: string;
  notes: string | null;
  projectName: string | null;
  startedAt: string;
  endedAt: string | null;
  durationMinutes: number;
  isManualSubmission: boolean;
}

interface WorkBreakRecord {
  id: string;
  category: WorkBreakCategory;
  note: string | null;
  startedAt: string;
  endedAt: string | null;
  durationMinutes: number;
}

interface MonitoringPolicy {
  enabled: boolean;
  workStart: string;
  workEnd: string;
  timezone: string;
  idleThresholdMinutes: number;
  allowManualActivities: boolean;
}

interface TimelineEvent {
  timestamp: string;
  label: string;
  kind: "checkin" | "tracking_start" | "tracking_stop" | "checkout" | "interrupted" | "activity" | "break";
  detail?: string;
  isManual?: boolean;
}

interface CurrentSessionResponse {
  today: string;
  timezone: string;
  serverTime: string;
  expectedCheckoutAt: string;
  policy: MonitoringPolicy;
  attendance: {
    id: string;
    checkInAt: string | null;
    checkOutAt: string | null;
    status: string;
    wfh: boolean;
  } | null;
  session: WorkSessionRecord | null;
  activities: WorkActivityRecord[];
  breaks: WorkBreakRecord[];
  elapsedMinutes: number;
  timeline: TimelineEvent[];
}

interface HistoryResponse {
  data: WorkSessionRecord[];
  total: number;
}

interface DeviceRecord {
  id: string;
  deviceName: string;
  platform: "windows" | "browser_extension";
  status: "active" | "revoked";
  lastSeenAt: string | null;
  createdAt: string;
}

function sessionVariant(status?: string): "emerald" | "amber" | "rose" | "slate" | "blue" {
  switch (status) {
    case "active":
      return "emerald";
    case "on_break":
      return "amber";
    case "interrupted":
      return "rose";
    case "completed":
      return "blue";
    default:
      return "slate";
  }
}

export default function WorkTrackerPage() {
  const { toast } = useToast();
  const [data, setData] = useState<CurrentSessionResponse | null>(null);
  const [history, setHistory] = useState<WorkSessionRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);

  // Add Work Activity modal state
  const [actOpen, setActOpen] = useState(false);
  const [actMode, setActMode] = useState<"live" | "manual">("live");
  const [actCategory, setActCategory] = useState<WorkActivityCategory>("development_programming");
  const [actDesc, setActDesc] = useState("");
  const [actProject, setActProject] = useState("");
  const [actNotes, setActNotes] = useState("");
  const [actStartTime, setActStartTime] = useState("09:30");
  const [actEndTime, setActEndTime] = useState("10:30");

  // Break modal state
  const [brkOpen, setBrkOpen] = useState(false);
  const [brkCategory, setBrkCategory] = useState<WorkBreakCategory>("tea");
  const [brkNote, setBrkNote] = useState("");

  // Extra Work / OT modal state
  const [otOpen, setOtOpen] = useState(false);
  const [otType, setOtType] = useState<OvertimeType>("employee_initiated");
  const [otStartTime, setOtStartTime] = useState("18:00");
  const [otEndTime, setOtEndTime] = useState("19:30");
  const [otReason, setOtReason] = useState("");
  const [otProject, setOtProject] = useState("");

  // Collector Devices state
  const [devices, setDevices] = useState<DeviceRecord[]>([]);
  const [devOpen, setDevOpen] = useState(false);
  const [devName, setDevName] = useState("");
  const [devPlatform, setDevPlatform] = useState<"windows" | "browser_extension">("windows");
  const [newToken, setNewToken] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const [cur, hist, devs] = await Promise.all([
        apiGet<CurrentSessionResponse>("/work-tracker/session/current"),
        apiGet<HistoryResponse>("/work-tracker/session/history", { page: 1, pageSize: 10 }),
        apiGet<DeviceRecord[]>("/work-tracker/devices"),
      ]);
      setData(cur);
      setHistory(hist.data ?? []);
      setDevices(devs ?? []);
    } catch (e) {
      toast(e instanceof ApiError ? e.message : "Failed to load work tracker", "error");
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    load();
  }, [load]);

  const onStart = async () => {
    setBusy(true);
    try {
      await apiPost("/work-tracker/session/start", {});
      toast("Work tracking started", "success");
      await load();
    } catch (e) {
      toast(e instanceof ApiError ? e.message : "Could not start tracking", "error");
    } finally {
      setBusy(false);
    }
  };

  const onStop = async () => {
    setBusy(true);
    try {
      await apiPost("/work-tracker/session/stop", { reason: "manual" });
      toast("Work tracking stopped", "success");
      await load();
    } catch (e) {
      toast(e instanceof ApiError ? e.message : "Could not stop tracking", "error");
    } finally {
      setBusy(false);
    }
  };

  const onCreateActivity = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!actDesc.trim()) {
      toast("Please enter a short description", "error");
      return;
    }
    setBusy(true);
    try {
      const today = data?.today ?? new Date().toISOString().slice(0, 10);
      const payload =
        actMode === "live"
          ? {
              mode: "live",
              category: actCategory,
              description: actDesc.trim(),
              projectName: actProject.trim() || undefined,
              notes: actNotes.trim() || undefined,
            }
          : {
              mode: "manual",
              category: actCategory,
              description: actDesc.trim(),
              projectName: actProject.trim() || undefined,
              notes: actNotes.trim() || undefined,
              startedAt: new Date(`${today}T${actStartTime}:00+05:30`).toISOString(),
              endedAt: new Date(`${today}T${actEndTime}:00+05:30`).toISOString(),
            };
      await apiPost("/work-tracker/activities", payload);
      toast(actMode === "live" ? "Work activity started" : "Manual work activity recorded", "success");
      setActOpen(false);
      setActDesc("");
      setActProject("");
      setActNotes("");
      await load();
    } catch (err) {
      toast(err instanceof ApiError ? err.message : "Could not save activity", "error");
    } finally {
      setBusy(false);
    }
  };

  const onEndActivity = async (id: string) => {
    setBusy(true);
    try {
      await apiPost(`/work-tracker/activities/${id}/end`, {});
      toast("Work activity ended", "success");
      await load();
    } catch (err) {
      toast(err instanceof ApiError ? err.message : "Could not end activity", "error");
    } finally {
      setBusy(false);
    }
  };

  const onStartBreak = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      await apiPost("/work-tracker/breaks/start", {
        category: brkCategory,
        note: brkNote.trim() || undefined,
      });
      toast("Break started", "success");
      setBrkOpen(false);
      setBrkNote("");
      await load();
    } catch (err) {
      toast(err instanceof ApiError ? err.message : "Could not start break", "error");
    } finally {
      setBusy(false);
    }
  };

  const onEndBreak = async () => {
    setBusy(true);
    try {
      await apiPost("/work-tracker/breaks/end", {});
      toast("Break ended", "success");
      await load();
    } catch (err) {
      toast(err instanceof ApiError ? err.message : "Could not end break", "error");
    } finally {
      setBusy(false);
    }
  };

  const onMentionOvertime = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!otReason.trim()) {
      toast("Please mention the reason for extra work", "error");
      return;
    }
    setBusy(true);
    try {
      const today = data?.today ?? new Date().toISOString().slice(0, 10);
      await apiPost("/work-tracker/overtime", {
        workDate: today,
        startedAt: new Date(`${today}T${otStartTime}:00+05:30`).toISOString(),
        endedAt: new Date(`${today}T${otEndTime}:00+05:30`).toISOString(),
        type: otType,
        reason: otReason.trim(),
        projectName: otProject.trim() || undefined,
      });
      toast("Extra work (OT) recorded", "success");
      setOtOpen(false);
      setOtReason("");
      setOtProject("");
      await load();
    } catch (err) {
      toast(err instanceof ApiError ? err.message : "Could not record extra work", "error");
    } finally {
      setBusy(false);
    }
  };

  const onRegisterDevice = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!devName.trim()) {
      toast("Enter a device name", "error");
      return;
    }
    setBusy(true);
    try {
      const res = await apiPost<{ device: DeviceRecord; token: string }>("/work-tracker/devices/register", {
        deviceName: devName.trim(),
        platform: devPlatform,
      });
      setNewToken(res.token);
      setDevName("");
      toast("Device registered — copy your token now", "success");
      await load();
    } catch (err) {
      toast(err instanceof ApiError ? err.message : "Could not register device", "error");
    } finally {
      setBusy(false);
    }
  };

  const onRevokeDevice = async (id: string) => {
    setBusy(true);
    try {
      await apiPost(`/work-tracker/devices/${id}/revoke`, {});
      toast("Device revoked", "success");
      await load();
    } catch (err) {
      toast(err instanceof ApiError ? err.message : "Could not revoke device", "error");
    } finally {
      setBusy(false);
    }
  };

  if (loading) return <PageSkeleton />;

  const tz = data?.timezone ?? DEFAULT_TZ;
  const session = data?.session ?? null;
  const attendance = data?.attendance ?? null;
  const policy = data?.policy;
  const activities = data?.activities ?? [];
  const breaks = data?.breaks ?? [];
  const activeActivity = activities.find((a) => !a.endedAt) ?? null;
  const activeBreak = breaks.find((b) => !b.endedAt) ?? null;
  const trackingOn = Boolean(session?.isTrackingEnabled && (session.status === "active" || session.status === "on_break"));

  const canStart =
    Boolean(policy?.enabled) &&
    Boolean(attendance?.checkInAt) &&
    !attendance?.checkOutAt &&
    !trackingOn &&
    session?.stopReason !== "checkout" &&
    session?.stopReason !== "cutoff";

  return (
    <div className="space-y-6">
      <PageHeader
        title="Work Tracker"
        description={
          policy
            ? `Permitted work window: ${formatPolicyTime(policy.workStart)} – ${formatPolicyTime(policy.workEnd)} (${tz})`
            : undefined
        }
        action={
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="outline" size="sm" onClick={load} disabled={busy}>
              <RefreshCw className="h-4 w-4" /> Refresh
            </Button>
            <Button variant="outline" size="sm" onClick={() => setOtOpen(true)} disabled={busy}>
              <Clock className="h-4 w-4" /> Mention Extra Work (OT)
            </Button>
            <Button variant="outline" size="sm" onClick={() => { setNewToken(null); setDevOpen(true); }} disabled={busy}>
              <Laptop className="h-4 w-4" /> Collector Devices
            </Button>
            {trackingOn && policy?.allowManualActivities && (
              <Button size="sm" onClick={() => setActOpen(true)} disabled={busy}>
                <Plus className="h-4 w-4" /> Add Work Activity
              </Button>
            )}
            {trackingOn && !activeBreak && (
              <Button variant="outline" size="sm" onClick={() => setBrkOpen(true)} disabled={busy}>
                <Coffee className="h-4 w-4" /> Start Break
              </Button>
            )}
            {activeBreak && (
              <Button variant="outline" size="sm" onClick={onEndBreak} loading={busy}>
                <Coffee className="h-4 w-4" /> End Break ({WORK_BREAK_LABELS[activeBreak.category]})
              </Button>
            )}
            {trackingOn ? (
              <Button variant="destructive" size="sm" onClick={onStop} loading={busy}>
                <PauseCircle className="h-4 w-4" /> Stop Tracking
              </Button>
            ) : canStart ? (
              <Button size="sm" onClick={onStart} loading={busy}>
                <PlayCircle className="h-4 w-4" /> Start Tracking
              </Button>
            ) : null}
          </div>
        }
      />

      {/* Status banner */}
      <Card className="p-5">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-3">
            <div
              className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl ${
                trackingOn ? "bg-success-soft text-success" : "bg-soft text-muted"
              }`}
            >
              <Power className="h-5 w-5" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-base font-semibold text-ink">
                  {trackingOn ? (activeBreak ? "On Break" : "Tracking Active") : "Tracking Stopped"}
                </h2>
                <Badge variant={trackingOn ? "emerald" : "slate"}>
                  {trackingOn ? "ON" : "OFF"}
                </Badge>
                {session && (
                  <Badge variant={sessionVariant(session.status)}>
                    {prettify(session.status)}
                  </Badge>
                )}
              </div>
              <p className="mt-1 text-sm text-muted">
                {!policy?.enabled
                  ? "Work tracking is currently disabled by company policy."
                  : !attendance?.checkInAt
                    ? "Check in on the Attendance page to activate your work session."
                    : attendance.checkOutAt
                      ? `Checked out at ${formatTime(attendance.checkOutAt, tz)}. Tracking stopped automatically.`
                      : session?.stopReason === "cutoff"
                        ? `Tracking stopped automatically at the ${formatPolicyTime(policy.workEnd)} cutoff.`
                        : trackingOn
                          ? `Started at ${formatTime(session?.startedAt, tz)} · Scheduled cutoff ${formatTime(data?.expectedCheckoutAt, tz)}.`
                          : "Work session is currently stopped."}
              </p>
            </div>
          </div>

          {!attendance?.checkInAt && (
            <Link href="/attendance">
              <Button size="sm">Go to Attendance</Button>
            </Link>
          )}
        </div>

        {activeActivity && (
          <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-accent/30 bg-accent-soft/40 px-4 py-3">
            <div>
              <p className="text-xs font-semibold uppercase tracking-wide text-accent-ink">
                Current Activity · {WORK_ACTIVITY_LABELS[activeActivity.category]}
              </p>
              <p className="text-sm font-medium text-ink">
                {activeActivity.description} (started {formatTime(activeActivity.startedAt, tz)})
              </p>
            </div>
            <Button size="sm" variant="outline" onClick={() => onEndActivity(activeActivity.id)} loading={busy}>
              <Square className="h-3.5 w-3.5" /> End Activity
            </Button>
          </div>
        )}

        <div className="mt-4 flex items-center gap-2 rounded-lg border border-line bg-soft/60 px-3 py-2 text-xs text-muted">
          <ShieldCheck className="h-4 w-4 shrink-0 text-accent" />
          <span>
            Privacy-first tracking: active only during your permitted work session, stops immediately on checkout or cutoff, and never captures keystrokes, passwords, or private content.
          </span>
        </div>
      </Card>

      {/* Summary metrics */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
        <StatCard
          label="Check-in Time"
          value={attendance?.checkInAt ? formatTime(attendance.checkInAt, tz) : "—"}
          sub={attendance?.wfh ? "Work from home" : attendance ? prettify(attendance.status) : "Not checked in"}
          icon={Clock}
        />
        <StatCard
          label="Expected Checkout"
          value={data?.expectedCheckoutAt ? formatTime(data.expectedCheckoutAt, tz) : "—"}
          sub={`Cutoff ${policy ? formatPolicyTime(policy.workEnd) : "6:00 PM"}`}
          icon={Power}
        />
        <StatCard
          label="Elapsed Session"
          value={formatMinutes(data?.elapsedMinutes ?? 0)}
          sub="Actual recorded session"
          icon={Activity}
        />
        <StatCard
          label="Active / Idle"
          value={`${formatMinutes(session?.activeMinutes ?? 0)} / ${formatMinutes(session?.idleMinutes ?? 0)}`}
          sub="Recorded active vs idle"
          icon={Activity}
        />
        <StatCard
          label="Recorded Break"
          value={formatMinutes(session?.breakMinutes ?? 0)}
          sub="Tea, lunch & personal"
          icon={Coffee}
        />
      </div>

      {/* Today's Work Activities */}
      <Card className="p-5">
        <div className="mb-4 flex items-center justify-between">
          <div>
            <h3 className="text-base font-semibold text-ink">Today&apos;s Work Activities</h3>
            <p className="text-xs text-muted">Live and manually submitted work activities for today</p>
          </div>
          {trackingOn && policy?.allowManualActivities && (
            <Button size="sm" variant="outline" onClick={() => setActOpen(true)}>
              <Plus className="h-4 w-4" /> Add Work Activity
            </Button>
          )}
        </div>
        <Table<WorkActivityRecord>
          columns={[
            {
              key: "category",
              header: "Category",
              render: (r) => <span className="font-medium text-ink">{WORK_ACTIVITY_LABELS[r.category]}</span>,
            },
            {
              key: "desc",
              header: "Description",
              render: (r) => (
                <div>
                  <p className="text-sm text-ink">{r.description}</p>
                  {r.projectName && <p className="text-xs text-muted">{r.projectName}</p>}
                </div>
              ),
            },
            {
              key: "time",
              header: "Time",
              render: (r) =>
                `${formatTime(r.startedAt, tz)} – ${r.endedAt ? formatTime(r.endedAt, tz) : "In progress"}`,
            },
            {
              key: "duration",
              header: "Duration",
              render: (r) => (r.endedAt ? formatMinutes(r.durationMinutes) : "Active"),
            },
            {
              key: "type",
              header: "Entry Type",
              render: (r) => (
                <Badge variant={r.isManualSubmission ? "amber" : "blue"}>
                  {r.isManualSubmission ? "Manual Entry" : r.source === "manual" ? "Live Timer" : prettify(r.source)}
                </Badge>
              ),
            },
            {
              key: "action",
              header: "",
              render: (r) =>
                !r.endedAt ? (
                  <Button size="sm" variant="outline" onClick={() => onEndActivity(r.id)} disabled={busy}>
                    End
                  </Button>
                ) : null,
            },
          ]}
          rows={activities}
          rowKey={(r) => r.id}
          empty={
            <EmptyState
              icon={Activity}
              title="No work activities recorded today"
              description="Click + Add Work Activity to start tracking an activity or log missed offline work."
            />
          }
        />
      </Card>

      {/* Chronological Timeline */}
      <Card className="p-5">
        <h3 className="text-base font-semibold text-ink">Today&apos;s Work Timeline</h3>
        <p className="mt-0.5 text-xs text-muted">
          Events are shown strictly from actual recorded timestamps.
        </p>
        {data?.timeline && data.timeline.length > 0 ? (
          <ol className="mt-4 space-y-3 border-l-2 border-line pl-4">
            {data.timeline.map((ev, idx) => (
              <li key={`${ev.timestamp}-${idx}`} className="relative">
                <span className="absolute -left-[21px] top-1.5 h-2.5 w-2.5 rounded-full bg-accent ring-4 ring-surface" />
                <div className="flex flex-wrap items-center gap-2 text-sm">
                  <span className="font-mono text-xs text-muted">{formatTime(ev.timestamp, tz)}</span>
                  <span className="font-medium text-ink">{ev.label}</span>
                  {ev.detail && <span className="text-xs text-muted">({ev.detail})</span>}
                  {ev.isManual && <Badge variant="amber">Manual</Badge>}
                </div>
              </li>
            ))}
          </ol>
        ) : (
          <div className="mt-4">
            <EmptyState
              icon={Clock}
              title="No timeline events yet today"
              description="Check in through Attendance to start your work session timeline."
            />
          </div>
        )}
      </Card>

      {/* Recent Sessions */}
      <Card className="p-5">
        <h3 className="mb-4 text-base font-semibold text-ink">Recent Work Sessions</h3>
        <Table<WorkSessionRecord>
          columns={[
            { key: "date", header: "Date", render: (r) => formatDate(r.workDate) },
            { key: "status", header: "Status", render: (r) => <Badge variant={sessionVariant(r.status)}>{prettify(r.status)}</Badge> },
            { key: "start", header: "Started", render: (r) => formatTime(r.startedAt, tz) },
            { key: "end", header: "Ended", render: (r) => (r.endedAt ? formatTime(r.endedAt, tz) : "—") },
            { key: "reason", header: "Stop Reason", render: (r) => (r.stopReason ? prettify(r.stopReason) : "—") },
            { key: "active", header: "Active", render: (r) => formatMinutes(r.activeMinutes) },
            { key: "break", header: "Break", render: (r) => formatMinutes(r.breakMinutes) },
          ]}
          rows={history}
          rowKey={(r) => r.id}
          empty={
            <EmptyState
              icon={Activity}
              title="No previous work sessions"
              description="Your daily work sessions will appear here once you check in."
            />
          }
        />
      </Card>

      {/* Add Work Activity Dialog */}
      <Dialog open={actOpen} onClose={() => setActOpen(false)} title="Add Work Activity">
        <form onSubmit={onCreateActivity} className="space-y-4">
          <div className="flex gap-2">
            <Button
              type="button"
              size="sm"
              variant={actMode === "live" ? "primary" : "outline"}
              onClick={() => setActMode("live")}
            >
              Start Activity Now
            </Button>
            <Button
              type="button"
              size="sm"
              variant={actMode === "manual" ? "primary" : "outline"}
              onClick={() => setActMode("manual")}
            >
              Log Missed Activity
            </Button>
          </div>

          <FormField label="Activity Category" required>
            <Select
              value={actCategory}
              onChange={(e) => setActCategory(e.target.value as WorkActivityCategory)}
            >
              {Object.entries(WORK_ACTIVITY_LABELS).map(([k, label]) => (
                <option key={k} value={k}>
                  {label}
                </option>
              ))}
            </Select>
          </FormField>

          <FormField label="Short Description" required>
            <Input
              placeholder="e.g. Client discovery call, API debugging, reviewing contract"
              value={actDesc}
              onChange={(e) => setActDesc(e.target.value)}
            />
          </FormField>

          {actMode === "manual" && (
            <div className="grid grid-cols-2 gap-3">
              <FormField label="Start Time" required>
                <Input type="time" value={actStartTime} onChange={(e) => setActStartTime(e.target.value)} />
              </FormField>
              <FormField label="End Time" required>
                <Input type="time" value={actEndTime} onChange={(e) => setActEndTime(e.target.value)} />
              </FormField>
            </div>
          )}

          <FormField label="Client / Project (optional)">
            <Input
              placeholder="e.g. Attenza HRMS"
              value={actProject}
              onChange={(e) => setActProject(e.target.value)}
            />
          </FormField>

          <FormField label="Notes (optional)">
            <Textarea
              rows={2}
              placeholder="Any additional context..."
              value={actNotes}
              onChange={(e) => setActNotes(e.target.value)}
            />
          </FormField>

          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={() => setActOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" loading={busy}>
              {actMode === "live" ? "Start Activity" : "Save Manual Entry"}
            </Button>
          </div>
        </form>
      </Dialog>

      {/* Start Break Dialog */}
      <Dialog open={brkOpen} onClose={() => setBrkOpen(false)} title="Start Break">
        <form onSubmit={onStartBreak} className="space-y-4">
          <FormField label="Break Category" required>
            <Select
              value={brkCategory}
              onChange={(e) => setBrkCategory(e.target.value as WorkBreakCategory)}
            >
              {Object.entries(WORK_BREAK_LABELS).map(([k, label]) => (
                <option key={k} value={k}>
                  {label}
                </option>
              ))}
            </Select>
          </FormField>

          <FormField label="Note (optional)">
            <Input
              placeholder="e.g. Lunch break"
              value={brkNote}
              onChange={(e) => setBrkNote(e.target.value)}
            />
          </FormField>

          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={() => setBrkOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" loading={busy}>
              Start Break
            </Button>
          </div>
        </form>
      </Dialog>
      {/* Collector Devices */}
      <Card className="p-5">
        <div className="mb-4 flex items-center justify-between">
          <div>
            <h3 className="text-base font-semibold text-ink">Desktop &amp; Browser Collector Devices</h3>
            <p className="text-xs text-muted">
              Register your Windows laptop or browser extension to connect optional metadata-only tracking during active sessions.
            </p>
          </div>
          <Button size="sm" variant="outline" onClick={() => { setNewToken(null); setDevOpen(true); }}>
            <Plus className="h-4 w-4" /> Register Device
          </Button>
        </div>
        <Table<DeviceRecord>
          columns={[
            { key: "name", header: "Device", render: (r) => r.deviceName },
            { key: "platform", header: "Platform", render: (r) => prettify(r.platform) },
            {
              key: "status",
              header: "Status",
              render: (r) => <Badge variant={r.status === "active" ? "emerald" : "rose"}>{prettify(r.status)}</Badge>,
            },
            {
              key: "lastSeen",
              header: "Last Seen",
              render: (r) => (r.lastSeenAt ? formatTime(r.lastSeenAt, tz) : "Never"),
            },
            {
              key: "action",
              header: "",
              render: (r) =>
                r.status === "active" ? (
                  <Button size="sm" variant="destructive" onClick={() => onRevokeDevice(r.id)} disabled={busy}>
                    <Trash2 className="h-3.5 w-3.5" /> Revoke
                  </Button>
                ) : null,
            },
          ]}
          rows={devices}
          rowKey={(r) => r.id}
          empty={
            <EmptyState
              icon={Laptop}
              title="No collector devices registered"
              description="Register a device to generate a token for the Windows collector or Chrome/Edge extension."
            />
          }
        />
      </Card>

      {/* Mention Extra Work (OT) Dialog */}
      <Dialog open={otOpen} onClose={() => setOtOpen(false)} title="Mention Extra Work (OT)">
        <form onSubmit={onMentionOvertime} className="space-y-4">
          <FormField label="Extra Work Type">
            <Select value={otType} onChange={(e) => setOtType(e.target.value as OvertimeType)}>
              <option value="employee_initiated">Voluntary / Employee Initiated</option>
              <option value="unplanned_client">Unplanned Client Work</option>
              <option value="pre_approved">Pre-approved Overtime</option>
            </Select>
          </FormField>
          <div className="grid grid-cols-2 gap-3">
            <FormField label="Start Time" required>
              <Input type="time" value={otStartTime} onChange={(e) => setOtStartTime(e.target.value)} />
            </FormField>
            <FormField label="End Time" required>
              <Input type="time" value={otEndTime} onChange={(e) => setOtEndTime(e.target.value)} />
            </FormField>
          </div>
          <FormField label="What extra work did you do?" required>
            <Textarea
              rows={2}
              value={otReason}
              onChange={(e) => setOtReason(e.target.value)}
              placeholder="e.g. Completed release deployment / client support after 6:00 PM"
            />
          </FormField>
          <FormField label="Client / Project (optional)">
            <Input value={otProject} onChange={(e) => setOtProject(e.target.value)} placeholder="Optional" />
          </FormField>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={() => setOtOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" loading={busy}>
              Save Extra Work
            </Button>
          </div>
        </form>
      </Dialog>

      {/* Register Collector Device Dialog */}
      <Dialog open={devOpen} onClose={() => setDevOpen(false)} title="Register Collector Device">
        {newToken ? (
          <div className="space-y-3">
            <p className="text-sm font-medium text-ink">
              Copy this Device Token now — it will not be shown again:
            </p>
            <div className="break-all rounded-lg border border-line bg-soft p-3 font-mono text-xs text-ink">
              {newToken}
            </div>
            <p className="text-xs text-muted">Run the Windows collector POC with:</p>
            <div className="break-all rounded-lg border border-line bg-soft p-2.5 font-mono text-[11px] text-muted">
              .\poc\windows-collector\attenza-collector.ps1 -ApiBase &quot;{apiBase()}&quot; -DeviceToken &quot;{newToken}&quot;
            </div>
            <div className="flex justify-end pt-2">
              <Button onClick={() => setDevOpen(false)}>Done</Button>
            </div>
          </div>
        ) : (
          <form onSubmit={onRegisterDevice} className="space-y-4">
            <FormField label="Device Name" required>
              <Input value={devName} onChange={(e) => setDevName(e.target.value)} placeholder="e.g. Karthik Windows Laptop" />
            </FormField>
            <FormField label="Platform" required>
              <Select value={devPlatform} onChange={(e) => setDevPlatform(e.target.value as "windows" | "browser_extension")}>
                <option value="windows">Windows Desktop Collector</option>
                <option value="browser_extension">Chrome / Edge Browser Extension</option>
              </Select>
            </FormField>
            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="outline" onClick={() => setDevOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" loading={busy}>
                Generate Token
              </Button>
            </div>
          </form>
        )}
      </Dialog>
    </div>
  );
}
