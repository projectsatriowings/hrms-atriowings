"use client";

import { useRouter } from "next/navigation";
import { Tabs } from "@/components/ui/Tabs";
import { cn } from "@/lib/cn";

export type BillingSection = "invoices" | "quotations" | "customers";

const SECTION_HREF: Record<BillingSection, string> = {
  invoices: "/billing/invoices",
  quotations: "/billing/quotations",
  customers: "/billing/customers",
};

/** Section tabs shared by the billing list pages (Invoices / Quotations / Customers). */
export function BillingTabs({ active, className }: { active: BillingSection; className?: string }) {
  const router = useRouter();
  return (
    <div className={cn("overflow-x-auto pb-1", className)}>
      <Tabs
        tabs={[
          { id: "invoices", label: "Invoices" },
          { id: "quotations", label: "Quotations" },
          { id: "customers", label: "Customers" },
        ]}
        value={active}
        onChange={(id) => {
          const href = SECTION_HREF[id as BillingSection];
          if (href && id !== active) router.push(href);
        }}
      />
    </div>
  );
}
