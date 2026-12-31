"use client";

import { useEffect, useRef } from "react";
import { usePathname, useRouter } from "next/navigation";
import { useRequireAuth } from "@/context/AuthContext";
import { TopNav } from "./TopNav";
import { Skeleton } from "@/components/ui/Skeleton";
import { useToast } from "@/components/ui/Toast";
import { canUseFieldVisits } from "@hrms/shared";
import { canAccessPath } from "@/lib/nav";

function ShellLoading() {
  return (
    <div className="crextio-canvas min-h-screen px-4 py-4 sm:px-6">
      <div className="mx-auto max-w-[1440px]">
        <div className="mb-6 flex items-center justify-between gap-4">
          <Skeleton className="h-11 w-36 rounded-full" />
          <Skeleton className="hidden h-11 w-96 rounded-full lg:block" />
          <Skeleton className="h-11 w-36 rounded-full" />
        </div>
        <Skeleton className="mb-6 h-10 w-64" />
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {Array.from({ length: 4 }).map((_, i) => (
            <Skeleton key={i} className="h-28" />
          ))}
        </div>
        <Skeleton className="mt-4 h-64" />
      </div>
    </div>
  );
}

export function AppShell({ children }: { children: React.ReactNode }) {
  const user = useRequireAuth();
  const rawPathname = usePathname();
  const pathname = rawPathname.replace(/\/+$/, "") || "/";
  const router = useRouter();
  const { toast } = useToast();
  const deniedRef = useRef<string | null>(null);

  const allowed = user ? canAccessPath(user.role, pathname, user.employeeId, canUseFieldVisits(user)) : true;

  useEffect(() => {
    if (user && !allowed) {
      if (deniedRef.current !== pathname) {
        deniedRef.current = pathname;
        toast("Access denied — you do not have permission to view that page.", "error");
      }
      router.replace("/dashboard");
    }
  }, [user, allowed, pathname, router, toast]);

  if (!user || !allowed) return <ShellLoading />;

  const buildCommit = process.env.NEXT_PUBLIC_APP_COMMIT || "dev";

  return (
    <div className="crextio-canvas theme-fade flex min-h-screen flex-col text-ink">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded-full focus:bg-charcoal focus:px-4 focus:py-2 focus:text-sm focus:font-medium focus:text-white focus:shadow-lg"
      >
        Skip to main content
      </a>
      <TopNav />
      <main
        id="main-content"
        tabIndex={-1}
        className="animate-rise mx-auto w-full max-w-[1440px] flex-1 px-4 pb-10 pt-4 focus:outline-none sm:px-6"
      >
        {children}
      </main>
      <footer className="no-print border-t border-line/70 px-4 py-3 text-center text-xs text-muted sm:px-6">
        Attenza HRMS · Atriowings Technologies · Build{" "}
        <span className="font-mono font-medium text-inksoft">{buildCommit}</span>
      </footer>
    </div>
  );
}
