"use client";

import { useCallback, useEffect, useState } from "react";
import type { FieldVisitStatus } from "@hrms/shared";
import { Camera, CheckCircle2, CloudOff, MapPin, Play, Plus, RefreshCw, Upload } from "lucide-react";
import { useAuth } from "@/context/AuthContext";
import { apiBase, ApiError, apiGet, apiPost, getAccessToken } from "@/lib/api";
import {
  enqueueOfflineAction,
  listOfflineActions,
  removeOfflineAction,
  type OfflineVisitAction,
} from "@/lib/offline-field-visits";
import { DEFAULT_TZ, formatDate, formatMinutes, formatTime, prettify } from "@/lib/format";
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
import { Table } from "@/components/ui/Table";
import { Textarea } from "@/components/ui/Textarea";
import { useToast } from "@/components/ui/Toast";

interface VisitPhoto {
  id: string;
  originalName: string;
  mimeType: string;
  sizeBytes: number;
  lat: number | null;
  lng: number | null;
  caption: string | null;
  uploadedAt: string;
}

interface FieldVisitRow {
  id: string;
  visitDate: string;
  status: FieldVisitStatus;
  startedAt: string | null;
  endedAt: string | null;
  durationMinutes: number;
  startLat: number | null;
  startLng: number | null;
  endLat: number | null;
  endLng: number | null;
  gpsExceptionReason: string | null;
  notes: string | null;
  interactionSummary: string | null;
  employee?: { id: string; fullName: string; employeeCode: string };
  customer: { id: string; name: string };
  photos: VisitPhoto[];
}

interface CustomerOption {
  id: string;
  name: string;
  phone: string | null;
}

function statusVariant(s: FieldVisitStatus): "slate" | "blue" | "emerald" | "rose" {
  switch (s) {
    case "active":
      return "blue";
    case "completed":
      return "emerald";
    case "cancelled":
      return "rose";
    default:
      return "slate";
  }
}

async function captureGps(): Promise<{ latitude: number; longitude: number; accuracy: number } | { error: string }> {
  if (typeof navigator === "undefined" || !("geolocation" in navigator)) {
    return { error: "Geolocation is not supported on this device" };
  }
  return new Promise((resolve) => {
    navigator.geolocation.getCurrentPosition(
      (pos) =>
        resolve({
          latitude: pos.coords.latitude,
          longitude: pos.coords.longitude,
          accuracy: Math.round(pos.coords.accuracy),
        }),
      (err) => resolve({ error: err.message || "Location permission denied" }),
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 0 },
    );
  });
}

export default function FieldVisitsPage() {
  const { user } = useAuth();
  const { toast } = useToast();

  const [visits, setVisits] = useState<FieldVisitRow[]>([]);
  const [customers, setCustomers] = useState<CustomerOption[]>([]);
  const [pendingOffline, setPendingOffline] = useState<OfflineVisitAction[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);

  // Create visit dialog
  const [createOpen, setCreateOpen] = useState(false);
  const [customerId, setCustomerId] = useState("");
  const [notes, setNotes] = useState("");

  // Start / End GPS exception dialog
  const [gpsModal, setGpsModal] = useState<{ mode: "start" | "end"; visit: FieldVisitRow } | null>(null);
  const [gpsReason, setGpsReason] = useState("");
  const [interactionSummary, setInteractionSummary] = useState("");
  const [endNotes, setEndNotes] = useState("");

  // Photo viewer
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);

  const loadOffline = useCallback(async () => {
    try {
      const items = await listOfflineActions();
      setPendingOffline(items);
    } catch {
      setPendingOffline([]);
    }
  }, []);

  const load = useCallback(async () => {
    try {
      const [vRes, cRes] = await Promise.all([
        apiGet<{ data: FieldVisitRow[] }>("/field-visits", { page: 1, pageSize: 30 }),
        apiGet<CustomerOption[]>("/field-visits/customers"),
      ]);
      setVisits(vRes.data ?? []);
      setCustomers(cRes ?? []);
    } catch (e) {
      toast(e instanceof ApiError ? e.message : "Failed to load field visits", "error");
    } finally {
      setLoading(false);
    }
  }, [toast]);

  const syncOffline = useCallback(async () => {
    if (pendingOffline.length === 0 || (typeof navigator !== "undefined" && !navigator.onLine)) return;
    setBusy(true);
    let syncedCount = 0;
    for (const item of pendingOffline) {
      try {
        if (item.kind === "create") {
          await apiPost<FieldVisitRow>("/field-visits", {
            customerId: item.customerId,
            notes: item.notes,
            clientSyncId: item.clientSyncId,
          });
        } else if (item.kind === "start") {
          await apiPost(`/field-visits/${item.visitId}/start`, {
            latitude: item.latitude,
            longitude: item.longitude,
            accuracy: item.accuracy,
            gpsExceptionReason: item.gpsExceptionReason,
          });
        } else if (item.kind === "photo") {
          const form = new FormData();
          form.append("file", item.blob, item.fileName);
          if (item.latitude !== undefined && item.longitude !== undefined) {
            form.append("latitude", String(item.latitude));
            form.append("longitude", String(item.longitude));
            if (item.accuracy !== undefined) form.append("accuracy", String(item.accuracy));
          }
          const token = getAccessToken();
          const res = await fetch(`${apiBase()}/field-visits/${item.visitId}/photos`, {
            method: "POST",
            headers: token ? { Authorization: `Bearer ${token}` } : {},
            credentials: "include",
            body: form,
          });
          if (!res.ok) throw new Error("Photo sync failed");
        } else if (item.kind === "end") {
          await apiPost(`/field-visits/${item.visitId}/end`, {
            latitude: item.latitude,
            longitude: item.longitude,
            accuracy: item.accuracy,
            gpsExceptionReason: item.gpsExceptionReason,
            notes: item.notes,
            interactionSummary: item.interactionSummary,
          });
        }
        await removeOfflineAction(item.id);
        syncedCount += 1;
      } catch (err) {
        await enqueueOfflineAction({
          ...item,
          status: "failed",
          lastError: err instanceof Error ? err.message : "Sync failed",
        }).catch(() => {});
      }
    }
    await loadOffline();
    setBusy(false);
    if (syncedCount > 0) {
      toast(`Synced ${syncedCount} offline field item(s)`, "success");
      await load();
    }
  }, [pendingOffline, loadOffline, load, toast]);

  useEffect(() => {
    loadOffline();
    load();
  }, [loadOffline, load]);

  useEffect(() => {
    window.addEventListener("online", syncOffline);
    return () => window.removeEventListener("online", syncOffline);
  }, [syncOffline]);

  const onCreateVisit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!customerId) {
      toast("Select a customer", "error");
      return;
    }
    const clientSyncId = `fv-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
    setBusy(true);
    try {
      await apiPost("/field-visits", {
        customerId,
        notes: notes.trim() || undefined,
        clientSyncId,
      });
      toast("Field visit created", "success");
      setCreateOpen(false);
      setCustomerId("");
      setNotes("");
      await load();
    } catch {
      const cust = customers.find((c) => c.id === customerId);
      try {
        await enqueueOfflineAction({
          id: clientSyncId,
          kind: "create",
          clientSyncId,
          customerId,
          customerName: cust?.name,
          notes: notes.trim() || undefined,
          status: "pending",
          createdAt: new Date().toISOString(),
        });
        await loadOffline();
        toast("Offline: visit queued in IndexedDB and will sync when online", "info");
        setCreateOpen(false);
      } catch (qErr) {
        toast(qErr instanceof Error ? qErr.message : "Could not store offline visit", "error");
      }
    } finally {
      setBusy(false);
    }
  };

  const onStartVisit = async (visit: FieldVisitRow) => {
    setBusy(true);
    toast("Requesting GPS location for visit start...", "info");
    const gps = await captureGps();
    if ("error" in gps) {
      setBusy(false);
      setGpsReason(gps.error);
      setGpsModal({ mode: "start", visit });
      return;
    }
    try {
      await apiPost(`/field-visits/${visit.id}/start`, gps);
      toast("Field visit started with GPS coordinates", "success");
      await load();
    } catch (e) {
      if (e instanceof ApiError) {
        toast(e.message, "error");
      } else {
        try {
          await enqueueOfflineAction({
            id: `start-${visit.id}`,
            kind: "start",
            visitId: visit.id,
            ...gps,
            status: "pending",
            createdAt: new Date().toISOString(),
          });
          await loadOffline();
          toast("Offline: visit start queued in IndexedDB", "info");
        } catch (qErr) {
          toast(qErr instanceof Error ? qErr.message : "Could not queue visit start", "error");
        }
      }
    } finally {
      setBusy(false);
    }
  };

  const onBeginEndVisit = (visit: FieldVisitRow) => {
    setGpsReason("");
    setInteractionSummary(visit.interactionSummary ?? "");
    setEndNotes(visit.notes ?? "");
    setGpsModal({ mode: "end", visit });
  };

  const onConfirmGpsModal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!gpsModal) return;
    setBusy(true);
    try {
      if (gpsModal.mode === "start") {
        await apiPost(`/field-visits/${gpsModal.visit.id}/start`, {
          gpsExceptionReason: gpsReason.trim() || "GPS unavailable",
        });
        toast("Field visit started (GPS exception recorded)", "success");
      } else {
        toast("Capturing final GPS location...", "info");
        const gps = await captureGps();
        const payload =
          "error" in gps
            ? {
                gpsExceptionReason: gpsReason.trim() || gps.error,
                notes: endNotes.trim() || undefined,
                interactionSummary: interactionSummary.trim() || undefined,
              }
            : {
                ...gps,
                notes: endNotes.trim() || undefined,
                interactionSummary: interactionSummary.trim() || undefined,
              };
        try {
          await apiPost(`/field-visits/${gpsModal.visit.id}/end`, payload);
          toast("Field visit completed", "success");
        } catch (err) {
          if (err instanceof ApiError) throw err;
          await enqueueOfflineAction({
            id: `end-${gpsModal.visit.id}`,
            kind: "end",
            visitId: gpsModal.visit.id,
            ...payload,
            status: "pending",
            createdAt: new Date().toISOString(),
          });
          await loadOffline();
          toast("Offline: visit completion queued in IndexedDB", "info");
        }
      }
      setGpsModal(null);
      await load();
    } catch (err) {
      toast(err instanceof ApiError ? err.message : "Failed to update visit", "error");
    } finally {
      setBusy(false);
    }
  };

  const onUploadPhoto = async (visitId: string, file: File | undefined) => {
    if (!file) return;
    setBusy(true);
    const gps = await captureGps();
    try {
      const form = new FormData();
      form.append("file", file);
      if (!("error" in gps)) {
        form.append("latitude", String(gps.latitude));
        form.append("longitude", String(gps.longitude));
        form.append("accuracy", String(gps.accuracy));
      }
      const token = getAccessToken();
      const res = await fetch(`${apiBase()}/field-visits/${visitId}/photos`, {
        method: "POST",
        headers: token ? { Authorization: `Bearer ${token}` } : {},
        credentials: "include",
        body: form,
      });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(body?.error?.message ?? "Upload failed");
      }
      toast("Visit photo uploaded", "success");
      await load();
    } catch (err) {
      if (typeof navigator !== "undefined" && !navigator.onLine) {
        await enqueueOfflineAction({
          id: `photo-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
          kind: "photo",
          visitId,
          fileName: file.name,
          mimeType: file.type || "image/jpeg",
          blob: file,
          ...(!("error" in gps) ? gps : {}),
          status: "pending",
          createdAt: new Date().toISOString(),
        });
        await loadOffline();
        toast("Offline: photo saved in IndexedDB and will upload when online", "info");
      } else {
        toast(err instanceof Error ? err.message : "Could not upload photo", "error");
      }
    } finally {
      setBusy(false);
    }
  };

  const onViewPhoto = async (photoId: string) => {
    try {
      const token = getAccessToken();
      const res = await fetch(`${apiBase()}/field-visits/photos/${photoId}/file`, {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
        credentials: "include",
      });
      if (!res.ok) throw new Error("Unable to load photo");
      const blob = await res.blob();
      setPreviewUrl(URL.createObjectURL(blob));
    } catch (err) {
      toast(err instanceof Error ? err.message : "Could not open photo", "error");
    }
  };

  if (loading) return <PageSkeleton />;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Field Visits"
        description="Mobile-friendly customer visits with explicit GPS events and visit photo evidence"
        action={
          <div className="flex flex-wrap items-center gap-2">
            {pendingOffline.length > 0 && (
              <Button variant="outline" size="sm" onClick={syncOffline} loading={busy}>
                <CloudOff className="h-4 w-4" /> Sync Pending ({pendingOffline.length})
              </Button>
            )}
            <Button variant="outline" size="sm" onClick={load} disabled={busy}>
              <RefreshCw className="h-4 w-4" /> Refresh
            </Button>
            <Button size="sm" onClick={() => setCreateOpen(true)}>
              <Plus className="h-4 w-4" /> New Visit
            </Button>
          </div>
        }
      />

      <Card className="p-4 text-xs text-muted">
        <div className="flex items-center gap-2">
          <MapPin className="h-4 w-4 shrink-0 text-accent" />
          <span>
            Location is requested only when you start/end a visit or upload visit evidence — never continuous all-day GPS tracking.
          </span>
        </div>
      </Card>

      {pendingOffline.length > 0 && (
        <Card className="p-4">
          <div className="mb-2 flex items-center justify-between">
            <h3 className="text-sm font-semibold text-ink">Offline Sync Queue ({pendingOffline.length})</h3>
            <Button size="sm" variant="outline" onClick={syncOffline} loading={busy}>
              Sync Now
            </Button>
          </div>
          <ul className="space-y-1.5 text-xs">
            {pendingOffline.map((item) => (
              <li key={item.id} className="flex items-center justify-between gap-2 rounded border border-line px-2.5 py-1.5">
                <span className="text-ink">
                  {prettify(item.kind)} {item.kind === "photo" ? `(${item.fileName})` : item.kind === "create" && item.customerName ? `(${item.customerName})` : ""}
                </span>
                <Badge variant={item.status === "failed" ? "rose" : "amber"}>
                  {item.status === "failed" ? `Failed${item.lastError ? `: ${item.lastError}` : ""}` : "Pending Sync"}
                </Badge>
              </li>
            ))}
          </ul>
        </Card>
      )}

      <Card className="p-5">
        <Table<FieldVisitRow>
          columns={[
            {
              key: "customer",
              header: "Customer",
              render: (r) => (
                <div>
                  <p className="font-medium text-ink">{r.customer.name}</p>
                  {r.employee && <p className="text-xs text-muted">{r.employee.fullName}</p>}
                </div>
              ),
            },
            { key: "date", header: "Date", render: (r) => formatDate(r.visitDate) },
            {
              key: "status",
              header: "Status",
              render: (r) => <Badge variant={statusVariant(r.status)}>{prettify(r.status)}</Badge>,
            },
            {
              key: "time",
              header: "Start / End",
              render: (r) =>
                r.startedAt
                  ? `${formatTime(r.startedAt, DEFAULT_TZ)} – ${r.endedAt ? formatTime(r.endedAt, DEFAULT_TZ) : "Active"}`
                  : "Planned",
            },
            {
              key: "duration",
              header: "Duration",
              render: (r) => (r.endedAt ? formatMinutes(r.durationMinutes) : "—"),
            },
            {
              key: "gps",
              header: "GPS",
              render: (r) =>
                r.startLat != null ? (
                  <Badge variant="emerald">Verified</Badge>
                ) : r.gpsExceptionReason ? (
                  <Badge variant="amber">Exception</Badge>
                ) : (
                  <Badge variant="slate">Pending</Badge>
                ),
            },
            {
              key: "photos",
              header: "Photos",
              render: (r) => (
                <div className="flex flex-wrap gap-1">
                  {r.photos.map((p, idx) => (
                    <Button key={p.id} size="sm" variant="outline" onClick={() => onViewPhoto(p.id)}>
                      <Camera className="h-3.5 w-3.5" /> #{idx + 1}
                    </Button>
                  ))}
                  {r.photos.length === 0 && <span className="text-xs text-muted">None</span>}
                </div>
              ),
            },
            {
              key: "actions",
              header: "Actions",
              render: (r) => {
                const isOwn = !r.employee || r.employee.id === user?.employeeId;
                if (!isOwn) return null;
                return (
                  <div className="flex flex-wrap items-center gap-1.5">
                    {r.status === "planned" && (
                      <Button size="sm" onClick={() => onStartVisit(r)} disabled={busy}>
                        <Play className="h-3.5 w-3.5" /> Start Visit
                      </Button>
                    )}
                    {r.status === "active" && (
                      <>
                        <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-line bg-surface px-2.5 py-1.5 text-xs font-medium text-ink hover:bg-soft">
                          <Upload className="h-3.5 w-3.5" /> Photo
                          <input
                            type="file"
                            accept="image/jpeg,image/png,image/webp"
                            capture="environment"
                            className="hidden"
                            onChange={(e) => onUploadPhoto(r.id, e.target.files?.[0])}
                          />
                        </label>
                        <Button size="sm" onClick={() => onBeginEndVisit(r)} disabled={busy}>
                          <CheckCircle2 className="h-3.5 w-3.5" /> End Visit
                        </Button>
                      </>
                    )}
                  </div>
                );
              },
            },
          ]}
          rows={visits}
          rowKey={(r) => r.id}
          empty={
            <EmptyState
              icon={MapPin}
              title="No field visits yet"
              description="Create a customer visit to record start/end GPS and upload visit photos."
            />
          }
        />
      </Card>

      {/* New Visit Dialog */}
      <Dialog open={createOpen} onClose={() => setCreateOpen(false)} title="New Field Visit">
        <form onSubmit={onCreateVisit} className="space-y-4">
          <FormField label="Customer" required>
            <Select value={customerId} onChange={(e) => setCustomerId(e.target.value)}>
              <option value="">Select customer</option>
              {customers.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </Select>
          </FormField>
          <FormField label="Visit Notes (optional)">
            <Textarea rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Purpose of visit..." />
          </FormField>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={() => setCreateOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" loading={busy}>
              Create Visit
            </Button>
          </div>
        </form>
      </Dialog>

      {/* GPS Exception / End Visit Dialog */}
      <Dialog
        open={Boolean(gpsModal)}
        onClose={() => setGpsModal(null)}
        title={gpsModal?.mode === "start" ? "GPS Unavailable — Record Exception" : "Complete Field Visit"}
      >
        <form onSubmit={onConfirmGpsModal} className="space-y-4">
          {gpsModal?.mode === "end" && (
            <>
              <FormField label="Customer Interaction Summary">
                <Textarea
                  rows={2}
                  value={interactionSummary}
                  onChange={(e) => setInteractionSummary(e.target.value)}
                  placeholder="Key discussion points & next steps..."
                />
              </FormField>
              <FormField label="Meeting Notes">
                <Textarea rows={2} value={endNotes} onChange={(e) => setEndNotes(e.target.value)} />
              </FormField>
            </>
          )}
          <FormField
            label={gpsModal?.mode === "start" ? "GPS Exception Reason" : "GPS Exception Reason (if location denied)"}
            required={gpsModal?.mode === "start"}
          >
            <Input
              value={gpsReason}
              onChange={(e) => setGpsReason(e.target.value)}
              placeholder="e.g. Location permission denied / indoor signal unavailable"
            />
          </FormField>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={() => setGpsModal(null)}>
              Cancel
            </Button>
            <Button type="submit" loading={busy}>
              {gpsModal?.mode === "start" ? "Start with Exception" : "Submit Visit"}
            </Button>
          </div>
        </form>
      </Dialog>

      {/* Authenticated Photo Preview */}
      <Dialog open={Boolean(previewUrl)} onClose={() => setPreviewUrl(null)} title="Visit Photo Evidence">
        {previewUrl && (
          <img src={previewUrl} alt="Field visit evidence" className="max-h-[70vh] w-full rounded-lg object-contain" />
        )}
      </Dialog>
    </div>
  );
}
