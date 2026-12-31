import {
  Activity,
  BarChart3,
  Building2,
  CalendarCheck2,
  CalendarDays,
  CalendarOff,
  CheckSquare,
  Clock,
  FileCheck2,
  FileText,
  Fingerprint,
  LayoutDashboard,
  MapPin,
  Receipt,
  ScrollText,
  Settings,
  ShieldCheck,
  Umbrella,
  UserCheck,
  Users,
  Wallet,
  type LucideIcon,
} from "lucide-react";
import type { Role } from "@hrms/shared";

export interface NavItem {
  href: string;
  label: string;
  icon: LucideIcon;
  roles: Role[];
  exact?: boolean;
}

export interface NavSection {
  title: string;
  items: NavItem[];
}

const ALL: Role[] = ["employee", "hr", "md"];
const ADMIN: Role[] = ["hr", "md"];

export const NAV: NavSection[] = [
  {
    title: "Workspace",
    items: [
      { href: "/dashboard", label: "Dashboard", icon: LayoutDashboard, roles: ALL },
      { href: "/employees", label: "Employees", icon: Users, roles: ADMIN },
      { href: "/attendance", label: "Attendance", icon: Clock, roles: ALL, exact: true },
      { href: "/work-tracker", label: "Work Tracker", icon: Activity, roles: ALL, exact: true },
      { href: "/work-tracker/tasks", label: "Tasks", icon: CheckSquare, roles: ALL },
      { href: "/work-tracker/field-visits", label: "Field Visits", icon: MapPin, roles: ALL },
      { href: "/work-tracker/team", label: "Team Work Tracker", icon: BarChart3, roles: ADMIN },
      { href: "/leave", label: "Leave", icon: CalendarDays, roles: ALL },
      { href: "/payroll/payslips", label: "My Payslips", icon: Receipt, roles: ["employee"] },
    ],
  },
  {
    title: "Finance",
    items: [
      { href: "/payroll", label: "Payroll", icon: Wallet, roles: ADMIN },
      { href: "/billing/invoices", label: "Billing — Invoices", icon: FileText, roles: ADMIN },
      { href: "/billing/quotations", label: "Billing — Quotations", icon: FileCheck2, roles: ADMIN },
      { href: "/billing/customers", label: "Billing — Customers", icon: UserCheck, roles: ADMIN },
      { href: "/reports", label: "Reports", icon: BarChart3, roles: ADMIN },
      { href: "/attendance/monthly", label: "Monthly Attendance", icon: CalendarCheck2, roles: ADMIN },
    ],
  },
  {
    title: "Administration",
    items: [
      { href: "/admin/departments", label: "Departments & Designations", icon: Building2, roles: ADMIN },
      { href: "/admin/holidays", label: "Holidays & Policies", icon: CalendarOff, roles: ADMIN },
      { href: "/admin/leave-types", label: "Leave Types", icon: Umbrella, roles: ADMIN },
      { href: "/admin/users", label: "Users & Permissions", icon: ShieldCheck, roles: ADMIN },
      { href: "/admin/biometric", label: "Biometric Devices", icon: Fingerprint, roles: ADMIN },
      { href: "/admin/settings", label: "Company Settings", icon: Settings, roles: ["md"] },
      { href: "/admin/audit", label: "Audit Log", icon: ScrollText, roles: ADMIN },
    ],
  },
];

export const OPERATIONS_ITEMS: NavItem[] = [
  { href: "/work-tracker/tasks", label: "Tasks", icon: CheckSquare, roles: ADMIN },
  { href: "/work-tracker/field-visits", label: "Field Visits", icon: MapPin, roles: ADMIN },
  { href: "/work-tracker/team", label: "Team Work Tracker", icon: BarChart3, roles: ADMIN },
  { href: "/billing/invoices", label: "Billing — Invoices", icon: FileText, roles: ADMIN },
  { href: "/billing/quotations", label: "Billing — Quotations", icon: FileCheck2, roles: ADMIN },
  { href: "/billing/customers", label: "Billing — Customers", icon: UserCheck, roles: ADMIN },
  { href: "/reports", label: "Reports", icon: BarChart3, roles: ADMIN },
  { href: "/attendance/monthly", label: "Monthly Attendance", icon: CalendarCheck2, roles: ADMIN },
];

export function navFor(role: Role, fieldVisitsEnabled = true): NavSection[] {
  return NAV.map((s) => ({
    ...s,
    items: s.items.filter(
      (i) => i.roles.includes(role) && (fieldVisitsEnabled || i.href !== "/work-tracker/field-visits"),
    ),
  })).filter((s) => s.items.length > 0);
}

/** Primary top-level navigation pills shown in the centered floating bar. */
export function primaryNavFor(role: Role, fieldVisitsEnabled = true): NavItem[] {
  if (role === "employee") {
    return [
      { href: "/dashboard", label: "Dashboard", icon: LayoutDashboard, roles: ALL },
      { href: "/attendance", label: "Attendance", icon: Clock, roles: ALL, exact: true },
      { href: "/work-tracker", label: "Work Tracker", icon: Activity, roles: ALL, exact: true },
      { href: "/work-tracker/tasks", label: "Tasks", icon: CheckSquare, roles: ALL },
      ...(fieldVisitsEnabled
        ? [{ href: "/work-tracker/field-visits", label: "Field Visits", icon: MapPin, roles: ALL }]
        : []),
      { href: "/leave", label: "Leave", icon: CalendarDays, roles: ALL },
      { href: "/payroll/payslips", label: "My Payslips", icon: Receipt, roles: ["employee" as Role] },
    ];
  }
  return [
    { href: "/dashboard", label: "Dashboard", icon: LayoutDashboard, roles: ALL },
    { href: "/employees", label: "Employees", icon: Users, roles: ADMIN },
    { href: "/attendance", label: "Attendance", icon: Clock, roles: ALL, exact: true },
    { href: "/work-tracker", label: "Work Tracker", icon: Activity, roles: ALL, exact: true },
    { href: "/leave", label: "Leave", icon: CalendarDays, roles: ALL },
    { href: "/payroll", label: "Payroll", icon: Wallet, roles: ADMIN },
  ];
}

/** Operations & Administration grouped navigation for TopNav dropdowns. */
export function secondaryNavFor(role: Role): { operations: NavItem[]; admin: NavItem[] } {
  if (role === "employee") return { operations: [], admin: [] };
  const adminSection = NAV.find((s) => s.title === "Administration");
  return {
    operations: OPERATIONS_ITEMS.filter((i) => i.roles.includes(role)),
    admin: (adminSection?.items ?? []).filter((i) => i.roles.includes(role)),
  };
}

const TITLES: Array<[RegExp, string]> = [
  [/^\/dashboard$/, "Dashboard"],
  [/^\/employees\/import$/, "Import Employees"],
  [/^\/employees\/new$/, "Add Employee"],
  [/^\/employees\/[^/]+\/edit$/, "Edit Employee"],
  [/^\/employees\/[^/]+$/, "Employee Profile"],
  [/^\/employees$/, "Employees"],
  [/^\/attendance\/monthly$/, "Monthly Attendance"],
  [/^\/attendance$/, "Attendance"],
  [/^\/work-tracker\/team$/, "Team Work Tracker"],
  [/^\/work-tracker\/field-visits$/, "Field Visits"],
  [/^\/work-tracker\/tasks$/, "Tasks"],
  [/^\/work-tracker$/, "Work Tracker"],
  [/^\/leave\/apply$/, "Apply for Leave"],
  [/^\/leave\/my$/, "My Leave"],
  [/^\/leave\/balances$/, "Leave Balances"],
  [/^\/leave\/approvals$/, "Leave Approvals"],
  [/^\/leave\/calendar$/, "Team Calendar"],
  [/^\/leave$/, "Leave"],
  [/^\/payroll\/payslips$/, "My Payslips"],
  [/^\/payroll\/periods\/[^/]+$/, "Payroll Period"],
  [/^\/payroll$/, "Payroll"],
  [/^\/billing\/customers$/, "Customers"],
  [/^\/billing\/invoices\/new$/, "New Invoice"],
  [/^\/billing\/invoices\/[^/]+$/, "Invoice"],
  [/^\/billing\/invoices$/, "Invoices"],
  [/^\/billing\/quotations\/new$/, "New Quotation"],
  [/^\/billing\/quotations\/[^/]+\/edit$/, "Edit Quotation"],
  [/^\/billing\/quotations\/[^/]+$/, "Quotation"],
  [/^\/billing\/quotations$/, "Quotations"],
  [/^\/billing$/, "Billing"],
  [/^\/reports$/, "Reports"],
  [/^\/admin\/departments$/, "Departments & Designations"],
  [/^\/admin\/holidays$/, "Holidays & Policies"],
  [/^\/admin\/leave-types$/, "Leave Types"],
  [/^\/admin\/users$/, "Users & Permissions"],
  [/^\/admin\/biometric$/, "Biometric Devices"],
  [/^\/admin\/settings$/, "Company Settings"],
  [/^\/admin\/audit$/, "Audit Log"],
];

export function titleFor(pathname: string): string {
  for (const [re, title] of TITLES) {
    if (re.test(pathname)) return title;
  }
  return "Attenza";
}

/**
 * Route-level RBAC check for the web app shell.
 * Redirects unauthorized direct URL visits back to /dashboard.
 */
export function canAccessPath(
  role: Role,
  pathname: string,
  employeeId?: string | null,
  fieldVisitsEnabled = true,
): boolean {
  if (role === "md") return true;
  if (role === "hr") {
    return !pathname.startsWith("/admin/settings");
  }
  // Employee role
  if (pathname === "/dashboard") return true;
  if (pathname === "/attendance") return true;
  if (
    pathname === "/work-tracker" ||
    pathname === "/work-tracker/tasks" ||
    (fieldVisitsEnabled && pathname === "/work-tracker/field-visits")
  ) {
    return true;
  }
  if (
    pathname === "/leave" ||
    pathname === "/leave/apply" ||
    pathname === "/leave/my" ||
    pathname === "/leave/balances" ||
    pathname === "/leave/calendar"
  ) {
    return true;
  }
  if (pathname === "/payroll/payslips") return true;
  if (employeeId && pathname === `/employees/${employeeId}`) return true;
  return false;
}
