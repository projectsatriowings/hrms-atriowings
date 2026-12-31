"use client";

import { useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  Bell,
  ChevronDown,
  LogOut,
  Menu,
  Search,
  Settings,
  User as UserIcon,
  X,
} from "lucide-react";
import { useAuth } from "@/context/AuthContext";
import { useToast } from "@/components/ui/Toast";
import { SearchInput } from "@/components/ui/SearchInput";
import { Avatar } from "@/components/ui/Avatar";
import { Badge, StatusBadge } from "@/components/ui/Badge";
import { LogoMark } from "@/components/brand/Logo";
import { InstallButton } from "@/components/pwa/InstallButton";
import { apiGet, ApiError } from "@/lib/api";
import { canUseFieldVisits } from "@hrms/shared";
import { navFor, primaryNavFor, secondaryNavFor, type NavItem } from "@/lib/nav";
import { formatDateTime, roleLabel } from "@/lib/format";
import { cn } from "@/lib/cn";

const DRAWER_FOCUSABLE =
  'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

function isItemActive(pathname: string, item: NavItem): boolean {
  if (item.exact) return pathname === item.href;
  return pathname === item.href || pathname.startsWith(item.href + "/");
}

function isEditableTarget(el: EventTarget | null): boolean {
  if (!(el instanceof HTMLElement)) return false;
  const tag = el.tagName;
  return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || el.isContentEditable;
}

export function TopNav() {
  const { user, logout } = useAuth();
  const rawPathname = usePathname();
  const pathname = rawPathname.replace(/\/+$/, "") || "/";
  const router = useRouter();
  const { toast } = useToast();

  const [pending, setPending] = useState<number | null>(null);
  const [notifs, setNotifs] = useState<
    Array<{ id: string; key: string; title: string; status?: string; count?: number; link: string; at?: string }>
  >([]);

  const [opsOpen, setOpsOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);

  const [search, setSearch] = useState("");
  const [searching, setSearching] = useState(false);

  const opsRef = useRef<HTMLDivElement>(null);
  const settingsRef = useRef<HTMLDivElement>(null);
  const notifRef = useRef<HTMLDivElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const drawerRef = useRef<HTMLElement>(null);
  const hamburgerRef = useRef<HTMLButtonElement>(null);
  const mobileSearchInputRef = useRef<HTMLInputElement>(null);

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

  const closeAllDropdowns = () => {
    setOpsOpen(false);
    setSettingsOpen(false);
    setNotifOpen(false);
    setMenuOpen(false);
    setSearchOpen(false);
  };

  // Close menus/drawer on route change
  useEffect(() => {
    closeAllDropdowns();
    setMobileOpen(false);
  }, [pathname]);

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

  // Close menus on outside click or Escape, and handle Ctrl/Cmd+K or / when <main> has no search input
  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      const target = e.target as Node;
      if (opsRef.current && !opsRef.current.contains(target)) setOpsOpen(false);
      if (settingsRef.current && !settingsRef.current.contains(target)) setSettingsOpen(false);
      if (notifRef.current && !notifRef.current.contains(target)) setNotifOpen(false);
      if (menuRef.current && !menuRef.current.contains(target)) setMenuOpen(false);
      if (searchRef.current && !searchRef.current.contains(target)) setSearchOpen(false);
    };

    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        closeAllDropdowns();
        setMobileOpen(false);
        return;
      }

      if (
        canSearchEmployees &&
        (((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") ||
          (e.key === "/" && !isEditableTarget(e.target)))
      ) {
        const pageSearch = document.querySelector<HTMLInputElement>(
          'main input[type="search"]:not(:disabled), main input[placeholder*="Search" i]:not(:disabled)',
        );
        if (!pageSearch) {
          e.preventDefault();
          closeAllDropdowns();
          if (window.matchMedia("(min-width: 640px)").matches) {
            setSearchOpen(true);
            requestAnimationFrame(() => {
              searchInputRef.current?.focus();
              searchInputRef.current?.select();
            });
          } else {
            setMobileOpen(true);
            requestAnimationFrame(() => {
              mobileSearchInputRef.current?.focus();
              mobileSearchInputRef.current?.select();
            });
          }
        }
      }
    };

    document.addEventListener("mousedown", onClick);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onClick);
      document.removeEventListener("keydown", onKey);
    };
  }, [canSearchEmployees]);

  useEffect(() => {
    if (!searchOpen) return;
    const frame = requestAnimationFrame(() => {
      searchInputRef.current?.focus();
    });
    return () => cancelAnimationFrame(frame);
  }, [searchOpen]);

  // Mobile drawer focus entry, Tab trap, body scroll lock & focus restoration
  useEffect(() => {
    if (!mobileOpen) return;
    const prev = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const hamburgerBtn = hamburgerRef.current;
    const focusTimer = requestAnimationFrame(() => {
      if (document.activeElement && drawerRef.current?.contains(document.activeElement)) return;
      const first = drawerRef.current?.querySelector<HTMLElement>(DRAWER_FOCUSABLE);
      (first ?? drawerRef.current)?.focus();
    });

    const onDrawerKeyDown = (e: KeyboardEvent) => {
      if (e.key !== "Tab" || !drawerRef.current) return;
      const items = Array.from(drawerRef.current.querySelectorAll<HTMLElement>(DRAWER_FOCUSABLE));
      if (items.length === 0) return;
      const first = items[0]!;
      const last = items[items.length - 1]!;
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    };

    document.addEventListener("keydown", onDrawerKeyDown);
    document.body.style.overflow = "hidden";
    return () => {
      cancelAnimationFrame(focusTimer);
      document.removeEventListener("keydown", onDrawerKeyDown);
      document.body.style.overflow = "";
      (prev && document.contains(prev) ? prev : hamburgerBtn)?.focus();
    };
  }, [mobileOpen]);

  if (!user) return null;

  const fieldVisitsEnabled = canUseFieldVisits(user);
  const primaryItems = primaryNavFor(user.role, fieldVisitsEnabled);
  const { operations, admin } = secondaryNavFor(user.role);
  const sections = navFor(user.role, fieldVisitsEnabled);

  const opsActive = operations.some((item) => isItemActive(pathname, item));
  const adminActive = pathname.startsWith("/admin");

  const onNavKeyDown = (e: ReactKeyboardEvent<HTMLElement>) => {
    if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(e.key)) return;
    const items = Array.from(
      e.currentTarget.querySelectorAll<HTMLElement>("a[data-topnav-item='true'], button[data-topnav-item='true']"),
    );
    const idx = items.indexOf(e.target as HTMLElement);
    if (idx === -1 || items.length === 0) return;
    e.preventDefault();
    setOpsOpen(false);
    let next = idx;
    if (e.key === "ArrowRight") next = (idx + 1) % items.length;
    else if (e.key === "ArrowLeft") next = (idx - 1 + items.length) % items.length;
    else if (e.key === "Home") next = 0;
    else if (e.key === "End") next = items.length - 1;
    items[next]?.focus();
  };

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
        closeAllDropdowns();
        setMobileOpen(false);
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
    <>
      <header className="no-print sticky top-0 z-30 px-4 pb-2 pt-3 sm:px-6">
        <div className="mx-auto flex max-w-[1440px] items-center justify-between gap-3">
          {/* Left: Brand Pill */}
          <Link
            href="/dashboard"
            className="inline-flex shrink-0 items-center gap-2.5 rounded-full border border-line bg-surface px-3.5 py-2 shadow-pill transition-colors hover:bg-soft/60"
          >
            <LogoMark className="h-6 w-6 shrink-0" />
            <span className="text-sm font-semibold tracking-tight text-ink">Attenza</span>
            {user.companyName && (
              <span className="hidden max-w-[140px] truncate border-l border-line pl-2.5 text-xs text-muted xl:inline-block">
                {user.companyName}
              </span>
            )}
          </Link>

          {/* Center: Floating Pill Nav Bar */}
          <nav
            aria-label="Main navigation"
            onKeyDown={onNavKeyDown}
            className="hidden items-center gap-1 rounded-full border border-line bg-surface/95 p-1.5 shadow-pill backdrop-blur-md lg:flex"
          >
            {primaryItems.map((item) => {
              const active = isItemActive(pathname, item);
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  data-topnav-item="true"
                  className={cn(
                    "whitespace-nowrap rounded-full px-3 py-2 text-xs font-medium tracking-[-0.01em] transition-all duration-150 xl:px-4 xl:text-[13.5px]",
                    active
                      ? "bg-accent font-semibold text-white shadow-sm"
                      : "text-inksoft hover:bg-soft hover:text-ink",
                  )}
                >
                  {item.label}
                </Link>
              );
            })}

            {operations.length > 0 && (
              <div className="relative" ref={opsRef}>
                <button
                  type="button"
                  data-topnav-item="true"
                  aria-expanded={opsOpen}
                  aria-haspopup="menu"
                  onClick={() => {
                    const next = !opsOpen;
                    closeAllDropdowns();
                    setOpsOpen(next);
                  }}
                  className={cn(
                    "inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-3 py-2 text-xs font-medium tracking-[-0.01em] transition-all duration-150 xl:px-4 xl:text-[13.5px]",
                    opsActive || opsOpen
                      ? "bg-accent font-semibold text-white shadow-sm"
                      : "text-inksoft hover:bg-soft hover:text-ink",
                  )}
                >
                  <span>Operations</span>
                  <ChevronDown className={cn("h-3.5 w-3.5 transition-transform", opsOpen && "rotate-180")} />
                </button>

                {opsOpen && (
                  <div
                    role="menu"
                    className="animate-pop absolute left-0 top-full z-50 mt-2 w-60 rounded-3xl border border-line bg-surface p-2 shadow-xl"
                  >
                    {operations.map((item) => {
                      const active = isItemActive(pathname, item);
                      const Icon = item.icon;
                      return (
                        <Link
                          key={item.href}
                          href={item.href}
                          role="menuitem"
                          onClick={() => setOpsOpen(false)}
                          className={cn(
                            "flex items-center gap-2.5 rounded-2xl px-3 py-2 text-sm font-medium transition-colors",
                            active
                              ? "bg-accent font-semibold text-white"
                              : "text-inksoft hover:bg-soft hover:text-ink",
                          )}
                        >
                          <Icon className="h-4 w-4 shrink-0" />
                          <span className="truncate">{item.label}</span>
                        </Link>
                      );
                    })}
                  </div>
                )}
              </div>
            )}
          </nav>

          {/* Right: Utility Pill Cluster */}
          <div className="flex shrink-0 items-center gap-2">
            {/* Search trigger & popover (HR/MD) */}
            {canSearchEmployees && (
              <div className="relative hidden sm:block" ref={searchRef}>
                <button
                  type="button"
                  onClick={() => {
                    const next = !searchOpen;
                    closeAllDropdowns();
                    setSearchOpen(next);
                  }}
                  aria-expanded={searchOpen}
                  aria-label="Search employees"
                  title="Search employees (Ctrl/Cmd+K)"
                  className={cn(
                    "inline-flex h-10 w-10 items-center justify-center rounded-full border border-line bg-surface text-muted shadow-pill transition-colors hover:bg-soft hover:text-ink",
                    searchOpen && "border-charcoal bg-charcoal text-white hover:bg-charcoal hover:text-white",
                  )}
                >
                  <Search className="h-4 w-4" />
                </button>

                {searchOpen && (
                  <div className="animate-pop fixed inset-x-4 top-[68px] z-50 w-auto rounded-3xl border border-line bg-surface p-3 shadow-xl sm:absolute sm:inset-x-auto sm:right-0 sm:top-full sm:mt-2 sm:w-80">
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        runSearch();
                      }}
                    >
                      <SearchInput
                        ref={searchInputRef}
                        placeholder="Search employees…"
                        value={search}
                        onChange={(e) => setSearch(e.target.value)}
                      />
                    </form>
                    <p className="mt-2 px-1 text-[11px] text-muted">
                      Press Enter to jump to matching employee profile.
                    </p>
                  </div>
                )}
              </div>
            )}

            {/* Settings / Admin Pill (HR/MD) */}
            {admin.length > 0 && (
              <div className="relative hidden sm:block" ref={settingsRef}>
                <button
                  type="button"
                  aria-expanded={settingsOpen}
                  aria-haspopup="menu"
                  onClick={() => {
                    const next = !settingsOpen;
                    closeAllDropdowns();
                    setSettingsOpen(next);
                  }}
                  className={cn(
                    "inline-flex h-10 items-center gap-1.5 rounded-full border px-2.5 text-sm font-medium shadow-pill transition-colors xl:px-3.5",
                    adminActive || settingsOpen
                      ? "border-charcoal bg-charcoal text-white"
                      : "border-line bg-surface text-inksoft hover:bg-soft hover:text-ink",
                  )}
                >
                  <Settings className="h-4 w-4" />
                  <span className="hidden xl:inline">Settings</span>
                  <ChevronDown
                    className={cn("h-3.5 w-3.5 transition-transform", settingsOpen && "rotate-180")}
                  />
                </button>

                {settingsOpen && (
                  <div
                    role="menu"
                    className="animate-pop absolute right-0 top-full z-50 mt-2 w-64 rounded-3xl border border-line bg-surface p-2 shadow-xl"
                  >
                    <p className="px-3 py-1.5 text-[11px] font-semibold uppercase tracking-wider text-faint">
                      Administration
                    </p>
                    {admin.map((item) => {
                      const active = isItemActive(pathname, item);
                      const Icon = item.icon;
                      return (
                        <Link
                          key={item.href}
                          href={item.href}
                          role="menuitem"
                          onClick={() => setSettingsOpen(false)}
                          className={cn(
                            "flex items-center gap-2.5 rounded-2xl px-3 py-2 text-sm font-medium transition-colors",
                            active
                              ? "bg-accent font-semibold text-white"
                              : "text-inksoft hover:bg-soft hover:text-ink",
                          )}
                        >
                          <Icon className="h-4 w-4 shrink-0" />
                          <span className="truncate">{item.label}</span>
                        </Link>
                      );
                    })}
                  </div>
                )}
              </div>
            )}

            {/* Notification Bell */}
            <div className="relative" ref={notifRef}>
              <button
                type="button"
                onClick={() => {
                  const next = !notifOpen;
                  closeAllDropdowns();
                  setNotifOpen(next);
                  if (next) {
                    markAllSeen(notifs);
                    setPending(0);
                  }
                }}
                aria-expanded={notifOpen}
                aria-haspopup="menu"
                aria-label="Notifications"
                title="Notifications"
                className={cn(
                  "relative inline-flex h-10 w-10 items-center justify-center rounded-full border border-line bg-surface text-muted shadow-pill transition-colors hover:bg-soft hover:text-ink",
                  notifOpen && "border-charcoal bg-charcoal text-white hover:bg-charcoal hover:text-white",
                )}
              >
                <Bell className="h-4 w-4" />
                {pending !== null && pending > 0 && (
                  <span className="absolute -right-0.5 -top-0.5 flex h-5 min-w-5 items-center justify-center rounded-full bg-accent px-1 text-[10px] font-bold text-charcoal ring-2 ring-surface">
                    {pending > 99 ? "99+" : pending}
                  </span>
                )}
              </button>

              {notifOpen && (
                <div className="animate-pop fixed inset-x-4 top-[68px] z-50 w-auto rounded-3xl border border-line bg-surface p-2 shadow-xl sm:absolute sm:inset-x-auto sm:right-0 sm:top-full sm:mt-2 sm:w-96">
                  <div className="flex items-center justify-between border-b border-line px-3 py-2">
                    <p className="text-xs font-semibold uppercase tracking-wide text-muted">
                      Notifications
                    </p>
                    {notifs.length > 0 && <Badge variant="slate">{notifs.length}</Badge>}
                  </div>
                  {notifs.length === 0 ? (
                    <p className="px-3 py-6 text-center text-xs text-muted">
                      All caught up — no notifications.
                    </p>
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
                            className="flex w-full items-start justify-between gap-2 rounded-2xl px-3 py-2.5 text-left text-xs transition-colors hover:bg-soft"
                          >
                            <div className="min-w-0">
                              <p className="font-medium text-inksoft">{n.title}</p>
                              {n.at && (
                                <p className="mt-0.5 text-[11px] text-muted">
                                  {formatDateTime(n.at, user.companyTimezone)}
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

            {/* Profile Menu */}
            <div className="relative" ref={menuRef}>
              <button
                type="button"
                onClick={() => {
                  const next = !menuOpen;
                  closeAllDropdowns();
                  setMenuOpen(next);
                }}
                aria-expanded={menuOpen}
                aria-haspopup="menu"
                aria-label="User menu"
                className="inline-flex items-center gap-1.5 rounded-full border border-line bg-surface p-1 pr-2 shadow-pill transition-colors hover:bg-soft"
              >
                <Avatar name={user.employeeName || user.email} size="sm" />
                <ChevronDown
                  className={cn("hidden h-3.5 w-3.5 text-faint transition-transform sm:block", menuOpen && "rotate-180")}
                />
              </button>

              {menuOpen && (
                <div className="animate-pop absolute right-0 top-full z-50 mt-2 w-64 rounded-3xl border border-line bg-surface p-2 shadow-xl">
                  <div className="flex items-center gap-3 px-3 py-2.5">
                    <Avatar name={user.employeeName || user.email} />
                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold tracking-tight text-ink">
                        {user.employeeName || user.email}
                      </p>
                      <p className="truncate text-xs text-muted">{user.email}</p>
                      <Badge variant="accent" className="mt-1">
                        {roleLabel(user.role)}
                      </Badge>
                    </div>
                  </div>
                  <div className="space-y-0.5 border-t border-line pt-1.5">
                    {user.employeeId && (
                      <button
                        type="button"
                        onClick={() => {
                          setMenuOpen(false);
                          router.push(`/employees/${user.employeeId}`);
                        }}
                        className="flex w-full items-center gap-2.5 rounded-2xl px-3 py-2 text-sm text-inksoft transition-colors duration-150 hover:bg-soft hover:text-ink"
                      >
                        <UserIcon className="h-4 w-4 text-muted" /> My profile
                      </button>
                    )}
                    <InstallButton />
                    <button
                      type="button"
                      onClick={() => {
                        setMenuOpen(false);
                        logout();
                      }}
                      className="flex w-full items-center gap-2.5 rounded-2xl px-3 py-2 text-sm text-danger transition-colors duration-150 hover:bg-danger-soft"
                    >
                      <LogOut className="h-4 w-4" /> Sign out
                    </button>
                  </div>
                </div>
              )}
            </div>

            {/* Mobile Hamburger Button */}
            <button
              ref={hamburgerRef}
              type="button"
              onClick={() => {
                closeAllDropdowns();
                setMobileOpen(true);
              }}
              aria-label="Open menu"
              className="inline-flex h-10 w-10 items-center justify-center rounded-full border border-line bg-surface text-inksoft shadow-pill transition-colors hover:bg-soft lg:hidden"
            >
              <Menu className="h-5 w-5" />
            </button>
          </div>
        </div>
      </header>

      {/* Mobile slide-over drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden">
          <div
            className="absolute inset-0 bg-charcoal/40 backdrop-blur-sm"
            onClick={() => setMobileOpen(false)}
            aria-hidden
          />
          <aside
            ref={drawerRef}
            tabIndex={-1}
            role="dialog"
            aria-modal="true"
            aria-label="Mobile navigation"
            className="animate-pop absolute inset-y-0 right-0 flex w-[min(86vw,320px)] flex-col border-l border-line bg-surface shadow-2xl focus:outline-none"
          >
            <div className="flex items-center justify-between border-b border-line px-5 py-4">
              <div className="flex min-w-0 items-center gap-2.5">
                <LogoMark className="h-7 w-7 shrink-0" />
                <div className="min-w-0">
                  <p className="truncate text-sm font-semibold text-ink">Attenza</p>
                  {user.companyName && (
                    <p className="truncate text-[11px] text-muted">{user.companyName}</p>
                  )}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setMobileOpen(false)}
                aria-label="Close menu"
                className="rounded-full p-1.5 text-faint transition-colors hover:bg-soft hover:text-ink"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {canSearchEmployees && (
              <div className="border-b border-line px-4 py-3">
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    runSearch();
                  }}
                >
                  <SearchInput
                    ref={mobileSearchInputRef}
                    placeholder="Search employees…"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                  />
                </form>
              </div>
            )}

            <nav aria-label="Mobile navigation" className="flex-1 overflow-y-auto px-4 py-4">
              {sections.map((section) => (
                <div key={section.title} className="mb-5">
                  <p className="mb-1.5 px-3 text-[11px] font-semibold uppercase tracking-wider text-faint">
                    {section.title}
                  </p>
                  <ul className="space-y-1">
                    {section.items.map((item) => {
                      const active = isItemActive(pathname, item);
                      const Icon = item.icon;
                      return (
                        <li key={item.href}>
                          <Link
                            href={item.href}
                            onClick={() => setMobileOpen(false)}
                            className={cn(
                              "flex items-center gap-3 rounded-full px-3.5 py-2.5 text-sm transition-colors",
                              active
                                ? "bg-accent font-medium text-white shadow-sm"
                                : "text-inksoft hover:bg-soft hover:text-ink",
                            )}
                          >
                            <Icon className="h-4 w-4 shrink-0" />
                            <span className="truncate">{item.label}</span>
                          </Link>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              ))}
            </nav>

            <div className="space-y-1 border-t border-line p-4">
              {user.employeeId && (
                <button
                  type="button"
                  onClick={() => {
                    setMobileOpen(false);
                    router.push(`/employees/${user.employeeId}`);
                  }}
                  className="flex w-full items-center gap-2.5 rounded-full px-3.5 py-2.5 text-sm text-inksoft transition-colors hover:bg-soft hover:text-ink"
                >
                  <UserIcon className="h-4 w-4 text-muted" /> My profile
                </button>
              )}
              <InstallButton className="rounded-full px-3.5 py-2.5" />
              <button
                type="button"
                onClick={() => {
                  setMobileOpen(false);
                  logout();
                }}
                className="flex w-full items-center gap-2.5 rounded-full px-3.5 py-2.5 text-sm text-danger transition-colors hover:bg-danger-soft"
              >
                <LogOut className="h-4 w-4" /> Sign out
              </button>
            </div>
          </aside>
        </div>
      )}
    </>
  );
}
