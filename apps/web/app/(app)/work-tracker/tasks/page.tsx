"use client";

import { useCallback, useEffect, useState } from "react";
import type { WorkTaskPriority, WorkTaskStatus } from "@hrms/shared";
import { CheckCircle2, CheckSquare, Pause, Play, Plus, RefreshCw, XCircle } from "lucide-react";
import { useAuth } from "@/context/AuthContext";
import { ApiError, apiGet, apiPost } from "@/lib/api";
import { formatDate, formatMinutes, prettify } from "@/lib/format";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Dialog } from "@/components/ui/Dialog";
import { EmptyState } from "@/components/ui/EmptyState";
import { FilterPills } from "@/components/ui/FilterPills";
import { FormField } from "@/components/ui/FormField";
import { Input } from "@/components/ui/Input";
import { PageHeader } from "@/components/ui/PageHeader";
import { PageSkeleton } from "@/components/ui/Skeleton";
import { Select } from "@/components/ui/Select";
import { Table } from "@/components/ui/Table";
import { Textarea } from "@/components/ui/Textarea";
import { useToast } from "@/components/ui/Toast";

interface TaskRow {
  id: string;
  title: string;
  description: string | null;
  priority: WorkTaskPriority;
  status: WorkTaskStatus;
  dueDate: string | null;
  estimatedMinutes: number;
  actualMinutes: number;
  projectName: string | null;
  progressNotes: string | null;
  deliverableUrl: string | null;
  assignedTo: { id: string; fullName: string; employeeCode: string };
  customer: { id: string; name: string } | null;
}

interface EmployeeOption {
  id: string;
  fullName: string;
  employeeCode: string;
}

function statusVariant(s: WorkTaskStatus): "slate" | "blue" | "amber" | "emerald" | "rose" {
  switch (s) {
    case "in_progress":
      return "blue";
    case "paused":
      return "amber";
    case "in_review":
      return "amber";
    case "approved":
      return "emerald";
    case "rejected":
      return "rose";
    default:
      return "slate";
  }
}

function priorityVariant(p: WorkTaskPriority): "slate" | "blue" | "amber" | "rose" {
  switch (p) {
    case "urgent":
      return "rose";
    case "high":
      return "amber";
    case "medium":
      return "blue";
    default:
      return "slate";
  }
}

const STATUS_FILTERS = [
  { value: "", label: "All" },
  { value: "todo", label: "To Do" },
  { value: "in_progress", label: "In Progress" },
  { value: "paused", label: "Paused" },
  { value: "in_review", label: "In Review" },
  { value: "approved", label: "Approved" },
];

export default function TasksPage() {
  const { user, hasRole } = useAuth();
  const { toast } = useToast();
  const isManager = hasRole("hr", "md");

  const [tasks, setTasks] = useState<TaskRow[]>([]);
  const [employees, setEmployees] = useState<EmployeeOption[]>([]);
  const [statusFilter, setStatusFilter] = useState("");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);

  // Create task dialog
  const [createOpen, setCreateOpen] = useState(false);
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [assignedToId, setAssignedToId] = useState("");
  const [priority, setPriority] = useState<WorkTaskPriority>("medium");
  const [dueDate, setDueDate] = useState("");
  const [estimatedMinutes, setEstimatedMinutes] = useState("60");
  const [projectName, setProjectName] = useState("");

  // Complete task dialog
  const [completeTask, setCompleteTask] = useState<TaskRow | null>(null);
  const [progressNotes, setProgressNotes] = useState("");
  const [deliverableUrl, setDeliverableUrl] = useState("");

  // Review task dialog
  const [reviewTask, setReviewTask] = useState<TaskRow | null>(null);
  const [reviewNote, setReviewNote] = useState("");

  const load = useCallback(async () => {
    try {
      const res = await apiGet<{ data: TaskRow[] }>("/work-tracker/tasks", {
        page: 1,
        pageSize: 50,
        status: statusFilter || undefined,
      });
      setTasks(res.data ?? []);
      if (isManager) {
        const emps = await apiGet<{ data: EmployeeOption[] }>("/employees", { page: 1, pageSize: 100 });
        setEmployees(emps.data ?? []);
      }
    } catch (e) {
      toast(e instanceof ApiError ? e.message : "Failed to load tasks", "error");
    } finally {
      setLoading(false);
    }
  }, [statusFilter, isManager, toast]);

  useEffect(() => {
    load();
  }, [load]);

  const onCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !assignedToId) {
      toast("Title and assignee are required", "error");
      return;
    }
    setBusy(true);
    try {
      await apiPost("/work-tracker/tasks", {
        title: title.trim(),
        description: description.trim() || undefined,
        assignedToId,
        priority,
        dueDate: dueDate || undefined,
        estimatedMinutes: Number(estimatedMinutes) || 60,
        projectName: projectName.trim() || undefined,
      });
      toast("Task created", "success");
      setCreateOpen(false);
      setTitle("");
      setDescription("");
      setProjectName("");
      await load();
    } catch (err) {
      toast(err instanceof ApiError ? err.message : "Failed to create task", "error");
    } finally {
      setBusy(false);
    }
  };

  const onAction = async (id: string, action: "start" | "pause") => {
    setBusy(true);
    try {
      await apiPost(`/work-tracker/tasks/${id}/${action}`, {});
      toast(action === "start" ? "Task timer started" : "Task paused", "success");
      await load();
    } catch (err) {
      toast(err instanceof ApiError ? err.message : `Could not ${action} task`, "error");
    } finally {
      setBusy(false);
    }
  };

  const onCompleteSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!completeTask) return;
    setBusy(true);
    try {
      await apiPost(`/work-tracker/tasks/${completeTask.id}/complete`, {
        progressNotes: progressNotes.trim() || undefined,
        deliverableUrl: deliverableUrl.trim() || undefined,
      });
      toast("Task submitted for review", "success");
      setCompleteTask(null);
      setProgressNotes("");
      setDeliverableUrl("");
      await load();
    } catch (err) {
      toast(err instanceof ApiError ? err.message : "Could not complete task", "error");
    } finally {
      setBusy(false);
    }
  };

  const onReview = async (decision: "approved" | "rejected") => {
    if (!reviewTask) return;
    setBusy(true);
    try {
      await apiPost(`/work-tracker/tasks/${reviewTask.id}/review`, {
        decision,
        reviewNote: reviewNote.trim() || undefined,
      });
      toast(`Task ${decision}`, "success");
      setReviewTask(null);
      setReviewNote("");
      await load();
    } catch (err) {
      toast(err instanceof ApiError ? err.message : "Could not review task", "error");
    } finally {
      setBusy(false);
    }
  };

  if (loading) return <PageSkeleton />;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Work Tasks"
        description="Track assigned tasks, timers, deliverables, and reviews"
        action={
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="outline" size="sm" onClick={load} disabled={busy}>
              <RefreshCw className="h-4 w-4" /> Refresh
            </Button>
            {isManager && (
              <Button size="sm" onClick={() => setCreateOpen(true)}>
                <Plus className="h-4 w-4" /> New Task
              </Button>
            )}
          </div>
        }
      />

      <FilterPills options={STATUS_FILTERS} value={statusFilter} onChange={setStatusFilter} />

      <Card className="p-5">
        <Table<TaskRow>
          columns={[
            {
              key: "title",
              header: "Task",
              render: (r) => (
                <div>
                  <p className="font-medium text-ink">{r.title}</p>
                  {r.projectName && <p className="text-xs text-muted">{r.projectName}</p>}
                </div>
              ),
            },
            {
              key: "assignee",
              header: "Assignee",
              render: (r) => r.assignedTo.fullName,
            },
            {
              key: "priority",
              header: "Priority",
              render: (r) => <Badge variant={priorityVariant(r.priority)}>{prettify(r.priority)}</Badge>,
            },
            {
              key: "status",
              header: "Status",
              render: (r) => <Badge variant={statusVariant(r.status)}>{prettify(r.status)}</Badge>,
            },
            {
              key: "time",
              header: "Est / Actual",
              render: (r) => `${formatMinutes(r.estimatedMinutes)} / ${formatMinutes(r.actualMinutes)}`,
            },
            {
              key: "due",
              header: "Due",
              render: (r) => (r.dueDate ? formatDate(r.dueDate) : "—"),
            },
            {
              key: "actions",
              header: "Actions",
              render: (r) => {
                const isAssignee = user?.employeeId === r.assignedTo.id;
                return (
                  <div className="flex flex-wrap gap-1.5">
                    {isAssignee && (r.status === "todo" || r.status === "paused" || r.status === "rejected") && (
                      <Button size="sm" variant="outline" onClick={() => onAction(r.id, "start")} disabled={busy}>
                        <Play className="h-3.5 w-3.5" /> {r.status === "paused" ? "Resume" : "Start"}
                      </Button>
                    )}
                    {isAssignee && r.status === "in_progress" && (
                      <Button size="sm" variant="outline" onClick={() => onAction(r.id, "pause")} disabled={busy}>
                        <Pause className="h-3.5 w-3.5" /> Pause
                      </Button>
                    )}
                    {isAssignee && (r.status === "in_progress" || r.status === "paused" || r.status === "todo") && (
                      <Button
                        size="sm"
                        onClick={() => {
                          setCompleteTask(r);
                          setProgressNotes(r.progressNotes ?? "");
                          setDeliverableUrl(r.deliverableUrl ?? "");
                        }}
                        disabled={busy}
                      >
                        <CheckCircle2 className="h-3.5 w-3.5" /> Complete
                      </Button>
                    )}
                    {isManager && r.status === "in_review" && (
                      <Button size="sm" onClick={() => setReviewTask(r)} disabled={busy}>
                        Review
                      </Button>
                    )}
                  </div>
                );
              },
            },
          ]}
          rows={tasks}
          rowKey={(r) => r.id}
          empty={
            <EmptyState
              icon={CheckSquare}
              title="No tasks found"
              description={isManager ? "Create a task to assign work to your team." : "No tasks assigned to you yet."}
            />
          }
        />
      </Card>

      {/* Create Task Dialog */}
      <Dialog open={createOpen} onClose={() => setCreateOpen(false)} title="Create Work Task">
        <form onSubmit={onCreate} className="space-y-4">
          <FormField label="Task Title" required>
            <Input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. Prepare Q4 client deck" />
          </FormField>
          <FormField label="Assign To" required>
            <Select value={assignedToId} onChange={(e) => setAssignedToId(e.target.value)}>
              <option value="">Select employee</option>
              {employees.map((emp) => (
                <option key={emp.id} value={emp.id}>
                  {emp.fullName} ({emp.employeeCode})
                </option>
              ))}
            </Select>
          </FormField>
          <div className="grid grid-cols-2 gap-3">
            <FormField label="Priority">
              <Select value={priority} onChange={(e) => setPriority(e.target.value as WorkTaskPriority)}>
                <option value="low">Low</option>
                <option value="medium">Medium</option>
                <option value="high">High</option>
                <option value="urgent">Urgent</option>
              </Select>
            </FormField>
            <FormField label="Estimated Minutes">
              <Input type="number" min={5} value={estimatedMinutes} onChange={(e) => setEstimatedMinutes(e.target.value)} />
            </FormField>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <FormField label="Due Date">
              <Input type="date" value={dueDate} onChange={(e) => setDueDate(e.target.value)} />
            </FormField>
            <FormField label="Project / Client">
              <Input value={projectName} onChange={(e) => setProjectName(e.target.value)} placeholder="Optional" />
            </FormField>
          </div>
          <FormField label="Description">
            <Textarea rows={2} value={description} onChange={(e) => setDescription(e.target.value)} />
          </FormField>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={() => setCreateOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" loading={busy}>
              Create Task
            </Button>
          </div>
        </form>
      </Dialog>

      {/* Complete Task Dialog */}
      <Dialog open={Boolean(completeTask)} onClose={() => setCompleteTask(null)} title="Submit Task for Review">
        <form onSubmit={onCompleteSubmit} className="space-y-4">
          <FormField label="Progress Notes">
            <Textarea rows={3} value={progressNotes} onChange={(e) => setProgressNotes(e.target.value)} placeholder="Summary of work completed..." />
          </FormField>
          <FormField label="Deliverable Link (optional)">
            <Input type="url" value={deliverableUrl} onChange={(e) => setDeliverableUrl(e.target.value)} placeholder="https://..." />
          </FormField>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={() => setCompleteTask(null)}>
              Cancel
            </Button>
            <Button type="submit" loading={busy}>
              Submit for Review
            </Button>
          </div>
        </form>
      </Dialog>

      {/* Review Task Dialog */}
      <Dialog open={Boolean(reviewTask)} onClose={() => setReviewTask(null)} title="Review Submitted Task">
        <div className="space-y-4">
          <p className="text-sm font-medium text-ink">{reviewTask?.title}</p>
          {reviewTask?.progressNotes && <p className="text-sm text-muted">{reviewTask.progressNotes}</p>}
          {reviewTask?.deliverableUrl && (
            <a href={reviewTask.deliverableUrl} target="_blank" rel="noreferrer" className="text-xs text-accent underline">
              {reviewTask.deliverableUrl}
            </a>
          )}
          <FormField label="Review Note (optional)">
            <Textarea rows={2} value={reviewNote} onChange={(e) => setReviewNote(e.target.value)} />
          </FormField>
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="destructive" onClick={() => onReview("rejected")} loading={busy}>
              <XCircle className="h-4 w-4" /> Reject
            </Button>
            <Button onClick={() => onReview("approved")} loading={busy}>
              <CheckCircle2 className="h-4 w-4" /> Approve
            </Button>
          </div>
        </div>
      </Dialog>
    </div>
  );
}
