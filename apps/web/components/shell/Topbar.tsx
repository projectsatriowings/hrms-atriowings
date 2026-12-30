"use client";

import { useEffect, useRef, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { Bell, ChevronDown, LogOut, Menu, User as UserIcon } from "lucide-react";
import { useAuth } from "@/context/AuthContext";
import { useToast } from "@/components/ui/Toast";
import { SearchInput } from "@/components/ui/SearchInput";
import { Avatar } from "@/components/ui/Avatar";
import { Badge, StatusBadge } from "@/components/ui/Badge";
import { ThemeToggle } from "@/components/ui/ThemeToggle";
import { apiGet, ApiError } from "@/lib/api";
import { titleFor } from "@/lib/nav";
import { formatDateTime, roleLabel } from "@/lib/format";
import { cn } from "@/lib/cn";

export function Topbar({ onMenu }: { onMenu: () => void }) {
  const { user, logout } = useAuth();
  const pathname = usePathname();
  const router = useRouter();
  const { toast } = useToast();
  const [pending, setPending] = useState<number | null>(null);
  const [notifs, setNotifs] = useState<
    Array<{ id: string; key: string; title: string; status?: string; count?: number; link: string; at?: string }>
  >([]);
  const [notifOpen, setNotifOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [search, setSearch] = useState("");
  const [searching, setSearching] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  const notifRef = useRef<HTMLDivElement>(null);

  const canSearchEmployees = !!user && ["hr", "md"].includes(user.role);
  const isApprover = !!user && ["hr", "md"].includes(user.role);

  const seenStorageKey = user ? `attenza_seen_notif_${user.id}` : null;

  const readSeenSet = (): Set<string> => {
    if (!seenStorageKey || typeof window === "undefined") return new Set();
    try {
      const raw = window.localStorage.getItem(seenStorageKey);
      return raw ? new Set(JSON.parse(raw) as string[]) : new Set();
    } catch {
      return new Set();
    }
  };

  const markAllSeen = (items: Array<{ key: string }>) => {
    if (!seenStorageKey || typeof window === "undefined") return;
    try {
      const next = new Set(readSeenSet());
      for (const item of items) next.add(item.key);
      window.localStorage.setItem(seenStorageKey, JSON.stringify([...next].slice(-50)));
    } catch {
      /* ignore storage errors */
    }
  };

  // Notifications & badge
  useEffect(() => {
    if (!user) return;
    let cancelled = false;
    (async () => {
      try {
        const dash = await apiGet<{
          pendingLeaves?: number;
          exceptions?: Array<{ kind: string; label: string; count: number; link: string }>;
          my?: {
            notifications?: Array<{ id: string; title: string; status: string; link: string; at: string }>;
          };
        }>("/dashboard");
        if (cancelled) return;
        const seen = readSeenSet();
        if (isApprover) {
          const wfhPending = await apiGet<Array<{ id: string }>>("/attendance/wfh-requests/team", {
            status: "pending",
          }).catch(() => []);
          if (cancelled) return;
          const items: Array<{
            id: string;
            key: string;
            title: string;
            status?: string;
            count?: number;
            link: string;
            at?: string;
          }> = (dash.exceptions ?? []).map((ex) => ({
            id: ex.kind,
            key: `${ex.kind}:${ex.count}`,
            title: ex.label,
            count: ex.count,
            link: ex.link,
          }));
          if (wfhPending.length > 0) {
            items.unshift({
              id: "pending-wfh",
              key: `pending-wfh:${wfhPending.length}`,
              title: `${wfhPending.length} WFH request${wfhPending.length > 1 ? "s" : ""} awaiting decision`,
              count: wfhPending.length,
              link: "/leave/approvals",
            });
          }
          setNotifs(items);
          setPending(items.filter((i) => !seen.has(i.key)).length);
        } else {
          const list = (dash.my?.notifications ?? []).map((n) => ({
            ...n,
            key: `${n.id}:${n.status}:${n.at}`,
          }));
          setNotifs(list);
          setPending(list.filter((i) => !seen.has(i.key)).length);
        }
      } catch {
        if (!cancelled) {
          setNotifs([]);
          setPending(null);
        }
      }
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user, isApprover, pathname]);

  // Close menus on outside click or Escape
  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) setMenuOpen(false);
      if (notifRef.current && !notifRef.current.contains(e.target as Node)) setNotifOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setMenuOpen(false);
        setNotifOpen(false);
      }
    };
    document.addEventListener("mousedown", onClick);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onClick);
      document.removeEventListener("keydown", onKey);
    };
  }, []);

  const runSearch = async () => {
    const q = search.trim();
    if (!q || searching) return;
    setSearching(true);
    try {
      const r = await apiGet<{ data: Array<{ id: string; fullName: string }> }>("/employees", {
        search: q,
        pageSize: 5,
      });
      if (r.data.length > 0) {
        router.push(`/employees/${r.data[0]!.id}`);
        setSearch("");
      } else {
        toast(`No employee found for "${q}"`, "info");
      }
    } catch (e) {
      toast(e instanceof ApiError ? e.message : "Search failed", "error");
    } finally {
      setSearching(false);
    }
  };

  return (
    <header className="theme-fade no-print sticky top-0 z-30 border-b border-line bg-surface/70 backdrop-blur-xl">
      <div className="flex h-16 items-center gap-3 px-4 sm:px-6">
        <button
          onClick={onMenu}
          className="rounded-lg p-2 text-muted transition-colors duration-150 hover:bg-soft lg:hidden"
          aria-label="Open menu"
        >
          <Menu className="h-5 w-5" />
        </button>

        <h1 className="min-w-0 flex-1 truncate text-base font-semibold tracking-tight text-ink sm:text-lg">
          {titleFor(pathname)}
        </h1>

        {canSearchEmployees && (
          <form
            className="hidden w-64 md:block"
            onSubmit={(e) => {
              e.preventDefault();
              runSearch();
            }}
          >
            <SearchInput
              placeholder="Search employees…"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </form>
        )}

        <div className="relative" ref={notifRef}>
          <button
            type="button"
            onClick={() => {
              const next = !notifOpen;
              setNotifOpen(next);
              setMenuOpen(false);
              if (next) {
                markAllSeen(notifs);
                setPending(0);
              }
            }}
            aria-expanded={notifOpen}
            aria-haspopup="menu"
            className="relative rounded-lg p-2.5 text-muted transition-colors duration-150 hover:bg-soft hover:text-inksoft"
            aria-label="Notifications"
            title="Notifications"
          >
            <Bell className="h-5 w-5" />
            {pending !== null && pending > 0 && (
              <span className="absolute -right-0.5 -top-0.5 flex h-5 min-w-5 items-center justify-center rounded-full bg-danger px-1 text-[10px] font-bold text-white">
                {pending > 99 ? "99+" : pending}
              </span>
            )}
          </button>
          {notifOpen && (
            <div className="animate-pop absolute right-0 top-full z-50 mt-2 w-80 rounded-xl border border-line bg-surface/95 p-2 shadow-xl backdrop-blur-xl">
              <div className="flex items-center justify-between border-b border-line px-3 py-2">
                <p className="text-xs font-semibold uppercase tracking-wide text-muted">Notifications</p>
                {notifs.length > 0 && <Badge variant="slate">{notifs.length}</Badge>}
              </div>
              {notifs.length === 0 ? (
                <p className="px-3 py-6 text-center text-xs text-muted">All caught up — no notifications.</p>
              ) : (
                <ul className="max-h-80 divide-y divide-line overflow-y-auto py-1">
                  {notifs.map((n) => (
                    <li key={n.id}>
                      <button
                        type="button"
                        onClick={() => {
                          setNotifOpen(false);
                          router.push(n.link);
                        }}
                        className="flex w-full items-start justify-between gap-2 rounded-lg px-3 py-2.5 text-left text-xs transition-colors hover:bg-soft"
                      >
                        <div className="min-w-0">
                          <p className="font-medium text-inksoft">{n.title}</p>
                          {n.at && (
                            <p className="mt-0.5 text-[11px] text-muted">
                              {formatDateTime(n.at, user?.companyTimezone)}
                            </p>
                          )}
                        </div>
                        {n.status ? (
                          <StatusBadge status={n.status} />
                        ) : n.count !== undefined ? (
                          <Badge variant="amber">{n.count}</Badge>
                        ) : null}
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </div>

        <ThemeToggle />

        {user && (
          <div className="relative" ref={menuRef}>
            <button
              type="button"
              onClick={() => setMenuOpen((v) => !v)}
              aria-expanded={menuOpen}
              aria-haspopup="menu"
              className="flex items-center gap-2 rounded-lg p-1.5 transition-colors duration-150 hover:bg-soft"
              aria-label="User menu"
            >
              <Avatar name={user.employeeName || user.email} size="sm" />
              <ChevronDown className={cn("hidden h-4 w-4 text-faint sm:block", menuOpen && "rotate-180")} />
            </button>
            {menuOpen && (
              <div className="animate-pop absolute right-0 top-full z-50 mt-2 w-64 rounded-xl border border-line bg-surface/90 p-2 shadow-xl backdrop-blur-xl">
                <div className="flex items-center gap-3 px-3 py-2.5">
                  <Avatar name={user.employeeName || user.email} />
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold tracking-tight text-ink">
                      {user.employeeName || user.email}
                    </p>
                    <p className="truncate text-xs text-muted">{user.email}</p>
                    <Badge variant="slate" className="mt-1">
                      {roleLabel(user.role)}
                    </Badge>
                  </div>
                </div>
                <div className="border-t border-line pt-1">
                  {user.employeeId && (
                    <button
                      onClick={() => {
                        setMenuOpen(false);
                        router.push(`/employees/${user.employeeId}`);
                      }}
                      className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-sm text-muted transition-colors duration-150 hover:bg-soft"
                    >
                      <UserIcon className="h-4 w-4" /> My profile
                    </button>
                  )}
                  <button
                    onClick={() => {
                      setMenuOpen(false);
                      logout();
                    }}
                    className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-sm text-danger transition-colors duration-150 hover:bg-danger-soft"
                  >
                    <LogOut className="h-4 w-4" /> Sign out
                  </button>
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </header>
  );
}
