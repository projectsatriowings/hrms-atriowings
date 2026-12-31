"use client";

import { useRouter } from "next/navigation";
import { Tabs, type TabDef } from "@/components/ui/Tabs";
import { useAuth } from "@/context/AuthContext";
import { cn } from "@/lib/cn";

export type LeaveSection = "approvals" | "balances" | "calendar" | "my" | "apply";

const SECTION_HREF: Record<LeaveSection, string> = {
  approvals: "/leave/approvals",
  balances: "/leave/balances",
  calendar: "/leave/calendar",
  my: "/leave/my",
  apply: "/leave/apply",
};

/** Section tabs shared by the leave pages (role-aware). */
export function LeaveTabs({ active, className }: { active: LeaveSection; className?: string }) {
  const router = useRouter();
  const { hasRole } = useAuth();
  const isApprover = hasRole("hr", "md");

  const tabs: TabDef[] = isApprover
    ? [
        { id: "approvals", label: "Approvals" },
        { id: "balances", label: "Balances" },
        { id: "calendar", label: "Team calendar" },
        { id: "my", label: "My leave" },
        { id: "apply", label: "Apply" },
      ]
    : [
        { id: "my", label: "My leave" },
        { id: "apply", label: "Apply" },
        { id: "balances", label: "Balances" },
        { id: "calendar", label: "Team calendar" },
      ];

  return (
    <div className={cn("overflow-x-auto pb-1", className)}>
      <Tabs
        tabs={tabs}
        value={active}
        onChange={(id) => {
          const href = SECTION_HREF[id as LeaveSection];
          if (href && id !== active) router.push(href);
        }}
      />
    </div>
  );
}
