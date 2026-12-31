"use client";

import { useCallback, useEffect, useState } from "react";
import type { AppClassification, OvertimeStatus, OvertimeType } from "@hrms/shared";
import { Activity, CheckCircle2, Clock, Coffee, Laptop, MapPin, Plus, RefreshCw, Settings, Shield, Trash2, Users, XCircle } from "lucide-react";
import { ApiError, apiGet, apiPatch, apiPost } from "@/lib/api";
import { DEFAULT_TZ, formatDate, formatMinutes, formatTime, prettify, todayInTZ } from "@/lib/format";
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
import { useToast } from "@/components/ui/Toast";

interface EmployeeReportRow {
  employeeId: string;
  employeeCode: string;
  fullName: string;
  department: string;
  designation: string;
  checkedIn: boolean;
  checkInAt: string | null;
  checkOutAt: string | null;
  sessionStatus: string;
  activeMinutes: number;
  idleMinutes: number;
  breakMinutes: number;
  manualActivitiesCount: number;
  fieldVisitsCount: number;
  collectorDataStatus: "available" | "unavailable";
}

interface DepartmentRow {
  department: string;
  employees: number;
  activeSessions: number;
  activeMinutes: number;
  breakMinutes: number;
  fieldVisits: number;
}

interface ReportResponse {
  date: string;
  timezone: string;
  summary: {
    checkedInCount: number;
    activeSessionsCount: number;
    stoppedSessionsCount: number;
    totalActiveMinutes: number;
    totalIdleMinutes: number;
    totalBreakMinutes: number;
    manualActivitiesCount: number;
    fieldVisitsCount: number;
    pendingOvertimeCount: number;
  };
  employees: EmployeeReportRow[];
  departments: DepartmentRow[];
  appUsageSummary: Array<{ appOrDomain: string; durationMinutes: number }>;
}

interface OvertimeRow {
  id: string;
  workDate: string;
  durationMinutes: number;
  type: OvertimeType;
  reason: string;
  status: OvertimeStatus;
  payableApproved: boolean;
  employee: { id: string; fullName: string; employeeCode: string };
}

interface TimelineData {
  employee: { id: string; fullName: string; employeeCode: string };
  date: string;
  timeline: Array<{ timestamp: string; label: string; detail?: string; isManual?: boolean }>;
}

interface MonitoringPolicyForm {
  enabled: boolean;
  workStart: string;
  workEnd: string;
  timezone: string;
  idleThresholdMinutes: number;
  cutoffGraceMinutes: number;
  allowManualActivities: boolean;
  allowDesktopCollector: boolean;
  allowBrowserExtension: boolean;
  requireFieldPhoto: boolean;
  dataRetentionDays: number;
}

interface AppRuleRow {
  id: string;
  pattern: string;
  displayName: string;
  classification: AppClassification;
}

interface DeviceRow {
  id: string;
  employeeId: string;
  deviceName: string;
  platform: string;
  status: "active" | "revoked";
  lastSeenAt: string | null;
}

export default function TeamWorkTrackerPage() {
  const { toast } = useToast();
  const [date, setDate] = useState(() => todayInTZ(DEFAULT_TZ));
  const [report, setReport] = useState<ReportResponse | null>(null);
  const [overtime, setOvertime] = useState<OvertimeRow[]>([]);
  const [timeline, setTimeline] = useState<TimelineData | null>(null);
  const [policy, setPolicy] = useState<MonitoringPolicyForm | null>(null);
  const [policyOpen, setPolicyOpen] = useState(false);
  const [appRules, setAppRules] = useState<AppRuleRow[]>([]);
  const [rulesOpen, setRulesOpen] = useState(false);
  const [rulePattern, setRulePattern] = useState("");
  const [ruleName, setRuleName] = useState("");
  const [ruleClass, setRuleClass] = useState<AppClassification>("work");
  const [devices, setDevices] = useState<DeviceRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const [rep, ot, pol, rules, devs] = await Promise.all([
        apiGet<ReportResponse>("/work-tracker/reports", { date }),
        apiGet<{ data: OvertimeRow[] }>("/work-tracker/overtime", { page: 1, pageSize: 20 }),
        apiGet<MonitoringPolicyForm>("/work-tracker/policy"),
        apiGet<AppRuleRow[]>("/work-tracker/app-rules"),
        apiGet<DeviceRow[]>("/work-tracker/devices"),
      ]);
      setReport(rep);
      setOvertime(ot.data ?? []);
      setPolicy(pol);
      setAppRules(rules ?? []);
      setDevices(devs ?? []);
    } catch (e) {
      toast(e instanceof ApiError ? e.message : "Failed to load team work tracker", "error");
    } finally {
      setLoading(false);
    }
  }, [date, toast]);

  useEffect(() => {
    load();
  }, [load]);

  const openTimeline = async (employeeId: string) => {
    try {
      const res = await apiGet<TimelineData>(`/work-tracker/employee/${employeeId}/timeline`, { date });
      setTimeline(res);
    } catch (e) {
      toast(e instanceof ApiError ? e.message : "Could not load timeline", "error");
    }
  };

  const onDecideOvertime = async (id: string, decision: "approved" | "rejected", payableApproved = false) => {
    setBusy(true);
    try {
      await apiPost(`/work-tracker/overtime/${id}/decide`, { decision, payableApproved });
      toast(`Overtime ${decision}`, "success");
      await load();
    } catch (e) {
      toast(e instanceof ApiError ? e.message : "Failed to update overtime", "error");
    } finally {
      setBusy(false);
    }
  };

  const onSavePolicy = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!policy) return;
    setBusy(true);
    try {
      await apiPatch("/work-tracker/policy", policy);
      toast("Monitoring policy updated", "success");
      setPolicyOpen(false);
      await load();
    } catch (err) {
      toast(err instanceof ApiError ? err.message : "Failed to save policy", "error");
    } finally {
      setBusy(false);
    }
  };

  const onAddRule = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!rulePattern.trim() || !ruleName.trim()) {
      toast("Pattern and display name are required", "error");
      return;
    }
    setBusy(true);
    try {
      await apiPost("/work-tracker/app-rules", {
        pattern: rulePattern.trim(),
        displayName: ruleName.trim(),
        classification: ruleClass,
      });
      toast("Application rule saved", "success");
      setRulePattern("");
      setRuleName("");
      await load();
    } catch (err) {
      toast(err instanceof ApiError ? err.message : "Failed to save rule", "error");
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
      toast(err instanceof ApiError ? err.message : "Failed to revoke device", "error");
    } finally {
      setBusy(false);
    }
  };

  if (loading) return <PageSkeleton />;

  const s = report?.summary;
  const tz = report?.timezone ?? DEFAULT_TZ;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Team Work Tracker"
        description="Company-wide work sessions, manual activities, field visits, and overtime approvals"
        action={
          <div className="flex flex-wrap items-center gap-2">
            <Input type="date" value={date} onChange={(e) => setDate(e.target.value)} className="w-40" />
            <Button variant="outline" size="sm" onClick={() => setPolicyOpen(true)} disabled={busy}>
              <Settings className="h-4 w-4" /> Monitoring Policy
            </Button>
            <Button variant="outline" size="sm" onClick={() => setRulesOpen(true)} disabled={busy}>
              <Shield className="h-4 w-4" /> App Rules ({appRules.length})
            </Button>
            <Button variant="outline" size="sm" onClick={load} disabled={busy}>
              <RefreshCw className="h-4 w-4" /> Refresh
            </Button>
          </div>
        }
      />

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard label="Checked In" value={s?.checkedInCount ?? 0} sub={`${s?.activeSessionsCount ?? 0} active · ${s?.stoppedSessionsCount ?? 0} stopped`} icon={Users} />
        <StatCard label="Active / Idle" value={`${formatMinutes(s?.totalActiveMinutes ?? 0)} / ${formatMinutes(s?.totalIdleMinutes ?? 0)}`} sub={`Break ${formatMinutes(s?.totalBreakMinutes ?? 0)}`} icon={Activity} />
        <StatCard label="Activities & Visits" value={`${s?.manualActivitiesCount ?? 0} / ${s?.fieldVisitsCount ?? 0}`} sub="Manual activities / Field visits" icon={MapPin} />
        <StatCard label="Overtime Pending" value={s?.pendingOvertimeCount ?? 0} sub="Separate from payroll" icon={Clock} />
      </div>

      {/* Employee Summary */}
      <Card className="p-5">
        <h3 className="mb-4 text-base font-semibold text-ink">Employee Work Summary ({formatDate(date)})</h3>
        <Table<EmployeeReportRow>
          columns={[
            {
              key: "emp",
              header: "Employee",
              render: (r) => (
                <div>
                  <p className="font-medium text-ink">{r.fullName}</p>
                  <p className="text-xs text-muted">{r.department}</p>
                </div>
              ),
            },
            {
              key: "status",
              header: "Session",
              render: (r) => (
                <Badge variant={r.sessionStatus === "active" ? "emerald" : r.sessionStatus === "on_break" ? "amber" : "slate"}>
                  {prettify(r.sessionStatus)}
                </Badge>
              ),
            },
            { key: "active", header: "Active / Idle", render: (r) => `${formatMinutes(r.activeMinutes)} / ${formatMinutes(r.idleMinutes)}` },
            { key: "break", header: "Break", render: (r) => formatMinutes(r.breakMinutes) },
            { key: "acts", header: "Activities", render: (r) => r.manualActivitiesCount },
            { key: "visits", header: "Field Visits", render: (r) => r.fieldVisitsCount },
            {
              key: "collector",
              header: "Collector",
              render: (r) => (
                <Badge variant={r.collectorDataStatus === "available" ? "blue" : "slate"}>
                  {r.collectorDataStatus === "available" ? "Available" : "Not collected"}
                </Badge>
              ),
            },
            {
              key: "timeline",
              header: "",
              render: (r) => (
                <Button size="sm" variant="outline" onClick={() => openTimeline(r.employeeId)}>
                  Timeline
                </Button>
              ),
            },
          ]}
          rows={report?.employees ?? []}
          rowKey={(r) => r.employeeId}
          empty={<EmptyState icon={Users} title="No employees found" description="Adjust filters or date." />}
        />
      </Card>

      {/* Department Summary */}
      <Card className="p-5">
        <h3 className="mb-4 text-base font-semibold text-ink">Department Summary</h3>
        <Table<DepartmentRow>
          columns={[
            { key: "dept", header: "Department", render: (r) => r.department },
            { key: "emps", header: "Employees", render: (r) => r.employees },
            { key: "active", header: "Active Sessions", render: (r) => r.activeSessions },
            { key: "mins", header: "Active Time", render: (r) => formatMinutes(r.activeMinutes) },
            { key: "brk", header: "Break Time", render: (r) => formatMinutes(r.breakMinutes) },
            { key: "fv", header: "Field Visits", render: (r) => r.fieldVisits },
          ]}
          rows={report?.departments ?? []}
          rowKey={(r) => r.department}
          empty={<EmptyState icon={Coffee} title="No department data" description="No active employees." />}
        />
      </Card>

      {/* Overtime Requests */}
      <Card className="p-5">
        <h3 className="mb-1 text-base font-semibold text-ink">Overtime &amp; Extra Work Requests</h3>
        <p className="mb-4 text-xs text-muted">
          Recorded extra work is tracked separately and never alters payroll calculations automatically.
        </p>
        <Table<OvertimeRow>
          columns={[
            { key: "emp", header: "Employee", render: (r) => r.employee.fullName },
            { key: "date", header: "Date", render: (r) => formatDate(r.workDate) },
            { key: "type", header: "Type", render: (r) => prettify(r.type) },
            { key: "dur", header: "Duration", render: (r) => formatMinutes(r.durationMinutes) },
            { key: "reason", header: "Reason", render: (r) => r.reason },
            {
              key: "status",
              header: "Status",
              render: (r) => (
                <Badge variant={r.status === "approved" ? "emerald" : r.status === "rejected" ? "rose" : "amber"}>
                  {prettify(r.status)}
                </Badge>
              ),
            },
            {
              key: "actions",
              header: "Decision",
              render: (r) =>
                r.status === "pending" ? (
                  <div className="flex gap-1.5">
                    <Button size="sm" onClick={() => onDecideOvertime(r.id, "approved", false)} disabled={busy}>
                      <CheckCircle2 className="h-3.5 w-3.5" /> Approve
                    </Button>
                    <Button size="sm" variant="destructive" onClick={() => onDecideOvertime(r.id, "rejected", false)} disabled={busy}>
                      <XCircle className="h-3.5 w-3.5" /> Reject
                    </Button>
                  </div>
                ) : (
                  <span className="text-xs text-muted">{r.payableApproved ? "Payable approved" : "Non-payable"}</span>
                ),
            },
          ]}
          rows={overtime}
          rowKey={(r) => r.id}
          empty={<EmptyState icon={Clock} title="No overtime requests" description="Extra work requests will appear here." />}
        />
      </Card>

      {/* Employee Timeline Dialog */}
      <Dialog open={Boolean(timeline)} onClose={() => setTimeline(null)} title={`Timeline — ${timeline?.employee.fullName ?? ""}`}>
        {timeline && timeline.timeline.length > 0 ? (
          <ol className="space-y-3 border-l-2 border-line pl-4">
            {timeline.timeline.map((ev, idx) => (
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
          <p className="text-sm text-muted">No recorded events for this date.</p>
        )}
      </Dialog>

      {/* Permitted Work App Usage Summary */}
      <Card className="p-5">
        <h3 className="mb-1 text-base font-semibold text-ink">Permitted Work Application Usage</h3>
        <p className="mb-4 text-xs text-muted">
          Only applications classified as Work are shown. Personal and restricted apps are never stored in detail.
        </p>
        <Table<{ appOrDomain: string; durationMinutes: number }>
          columns={[
            { key: "app", header: "Application / Domain", render: (r) => r.appOrDomain },
            { key: "dur", header: "Total Duration", render: (r) => formatMinutes(r.durationMinutes) },
          ]}
          rows={report?.appUsageSummary ?? []}
          rowKey={(r) => r.appOrDomain}
          empty={<EmptyState icon={Laptop} title="No collector usage data" description="Enable Desktop Collector or Browser Extension in Monitoring Policy and register a device." />}
        />
      </Card>

      {/* Company Collector Devices */}
      <Card className="p-5">
        <h3 className="mb-4 text-base font-semibold text-ink">Registered Collector Devices</h3>
        <Table<DeviceRow>
          columns={[
            { key: "name", header: "Device", render: (r) => r.deviceName },
            { key: "platform", header: "Platform", render: (r) => prettify(r.platform) },
            {
              key: "status",
              header: "Status",
              render: (r) => <Badge variant={r.status === "active" ? "emerald" : "rose"}>{prettify(r.status)}</Badge>,
            },
            { key: "seen", header: "Last Seen", render: (r) => (r.lastSeenAt ? formatTime(r.lastSeenAt, tz) : "Never") },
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
          empty={<EmptyState icon={Laptop} title="No registered devices" description="Employees can register their device tokens on the Work Tracker page." />}
        />
      </Card>

      {/* Monitoring Policy Dialog */}
      <Dialog open={policyOpen} onClose={() => setPolicyOpen(false)} title="Monitoring Policy Settings">
        {policy && (
          <form onSubmit={onSavePolicy} className="space-y-4">
            <div className="grid grid-cols-2 gap-3">
              <FormField label="Work Start (HH:mm)">
                <Input type="time" value={policy.workStart} onChange={(e) => setPolicy({ ...policy, workStart: e.target.value })} />
              </FormField>
              <FormField label="Work End / Cutoff (HH:mm)">
                <Input type="time" value={policy.workEnd} onChange={(e) => setPolicy({ ...policy, workEnd: e.target.value })} />
              </FormField>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <FormField label="Idle Threshold (mins)">
                <Input
                  type="number"
                  min={1}
                  max={120}
                  value={policy.idleThresholdMinutes}
                  onChange={(e) => setPolicy({ ...policy, idleThresholdMinutes: Number(e.target.value) || 10 })}
                />
              </FormField>
              <FormField label="Retention (days)">
                <Input
                  type="number"
                  min={7}
                  max={3650}
                  value={policy.dataRetentionDays}
                  onChange={(e) => setPolicy({ ...policy, dataRetentionDays: Number(e.target.value) || 90 })}
                />
              </FormField>
            </div>
            <div className="space-y-2 text-sm">
              <label className="flex items-center gap-2">
                <input type="checkbox" checked={policy.enabled} onChange={(e) => setPolicy({ ...policy, enabled: e.target.checked })} />
                <span>Enable Work Tracker</span>
              </label>
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={policy.allowManualActivities}
                  onChange={(e) => setPolicy({ ...policy, allowManualActivities: e.target.checked })}
                />
                <span>Allow Manual Work Activities</span>
              </label>
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={policy.allowDesktopCollector}
                  onChange={(e) => setPolicy({ ...policy, allowDesktopCollector: e.target.checked })}
                />
                <span>Allow Windows Desktop Collector</span>
              </label>
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={policy.allowBrowserExtension}
                  onChange={(e) => setPolicy({ ...policy, allowBrowserExtension: e.target.checked })}
                />
                <span>Allow Browser Extension Collector</span>
              </label>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="outline" onClick={() => setPolicyOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" loading={busy}>
                Save Policy
              </Button>
            </div>
          </form>
        )}
      </Dialog>

      {/* Application Rules Dialog */}
      <Dialog open={rulesOpen} onClose={() => setRulesOpen(false)} title="Application Classification Rules">
        <div className="space-y-4">
          <form onSubmit={onAddRule} className="grid grid-cols-1 gap-2 sm:grid-cols-3">
            <Input placeholder="Pattern (e.g. code.exe)" value={rulePattern} onChange={(e) => setRulePattern(e.target.value)} />
            <Input placeholder="Display name (e.g. VS Code)" value={ruleName} onChange={(e) => setRuleName(e.target.value)} />
            <div className="flex gap-2">
              <Select value={ruleClass} onChange={(e) => setRuleClass(e.target.value as AppClassification)}>
                <option value="work">Work</option>
                <option value="personal">Personal</option>
                <option value="restricted">Restricted</option>
              </Select>
              <Button type="submit" size="sm" loading={busy}>
                <Plus className="h-4 w-4" />
              </Button>
            </div>
          </form>
          <div className="max-h-60 overflow-y-auto">
            <Table<AppRuleRow>
              columns={[
                { key: "pattern", header: "Pattern", render: (r) => r.pattern },
                { key: "name", header: "Display Name", render: (r) => r.displayName },
                {
                  key: "class",
                  header: "Classification",
                  render: (r) => (
                    <Badge variant={r.classification === "work" ? "emerald" : r.classification === "personal" ? "amber" : "rose"}>
                      {prettify(r.classification)}
                    </Badge>
                  ),
                },
              ]}
              rows={appRules}
              rowKey={(r) => r.id}
              empty={<p className="py-4 text-center text-xs text-muted">No rules configured yet.</p>}
            />
          </div>
        </div>
      </Dialog>
    </div>
  );
}
