"use client";

import { useEffect } from "react";
import { usePathname } from "next/navigation";
import { useRequireAuth } from "@/context/AuthContext";
import { TopNav } from "./TopNav";
import { Skeleton } from "@/components/ui/Skeleton";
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

  const allowed = user ? canAccessPath(user.role, pathname, user.employeeId, canUseFieldVisits(user)) : true;

  useEffect(() => {
    if (user && !allowed && typeof window !== "undefined") {
      window.location.replace("/dashboard");
    }
  }, [user, allowed]);

  if (!user || !allowed) return <ShellLoading />;

  return (
    <div className="crextio-canvas theme-fade min-h-screen text-ink">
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
        className="animate-rise mx-auto w-full max-w-[1440px] px-4 pb-10 pt-4 focus:outline-none sm:px-6"
      >
        {children}
      </main>
    </div>
  );
}
