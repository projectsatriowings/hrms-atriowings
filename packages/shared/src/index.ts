// @hrms/shared — single source of truth for API shapes.
// Both apps/web (client validation) and apps/api (server validation) use these.

import { z } from "zod";
export { z };

// ── Common ─────────────────────────────────────────────────────────────

export const paginationQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
  search: z.string().optional(),
});
export type PaginationQuery = z.infer<typeof paginationQuerySchema>;

export interface Paginated<T> {
  data: T[];
  total: number;
  page: number;
  pageSize: number;
}

export interface ApiError {
  error: { code: string; message: string; details?: unknown };
}

export const roleSchema = z.enum(["employee", "hr", "md"]);
export type Role = z.infer<typeof roleSchema>;

/**
 * A YYYY-MM-DD string that must be a REAL calendar date. The regex alone
 * accepts impossibilities like 2026-02-30 (which JS Date silently rolls into
 * March) and 2026-13-45 (an Invalid Date that crashed Prisma writes) — the
 * refine round-trips through Date and compares, rejecting both.
 */
export const dateString = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD")
  .refine((s) => {
    const d = new Date(`${s}T00:00:00.000Z`);
    return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
  }, "Invalid calendar date");

// ── Auth ───────────────────────────────────────────────────────────────

export const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
});
export type LoginInput = z.infer<typeof loginSchema>;

export interface AuthUser {
  id: string;
  email: string;
  role: Role;
  companyId: string;
  companyName: string;
  companyTimezone: string;
  employeeId: string | null;
  employeeName: string | null;
  departmentName?: string | null;
  designationTitle?: string | null;
  mustChangePassword?: boolean;
}

const FIELD_VISIT_DEPTS = /\b(sales|marketing|business\s*dev|field|operations|client|account)\b/i;
const FIELD_VISIT_DESIGS = /\b(sales|field|bdm|bde|business\s*dev|account\s*manager|relationship|marketing)\b/i;

/** Field visits are enabled for HR/MD and for field-facing departments/designations (e.g. Sales, Marketing). */
export function canUseFieldVisits(
  user?: { role: Role; departmentName?: string | null; designationTitle?: string | null } | null,
): boolean {
  if (!user) return false;
  if (user.role === "hr" || user.role === "md") return true;
  const dept = user.departmentName ?? "";
  const desig = user.designationTitle ?? "";
  return FIELD_VISIT_DEPTS.test(dept) || FIELD_VISIT_DESIGS.test(desig);
}

export interface LoginResponse {
  accessToken: string;
  user: AuthUser;
}

// ── Employees ──────────────────────────────────────────────────────────

const blankToUndef = (v: unknown) =>
  typeof v === "string" && v.trim() === "" ? undefined : typeof v === "string" ? v.trim() : v;

export const postalAddressSchema = z.object({
  line: z.string().max(200).optional(),
  city: z.string().max(60).optional(),
  state: z.string().max(60).optional(),
  pin: z.preprocess(
    blankToUndef,
    z.string().regex(/^\d{6}$/, "Enter a valid 6-digit PIN code").optional(),
  ),
});
export type PostalAddress = z.infer<typeof postalAddressSchema>;

export const employeeAddressSchema = z.object({
  current: postalAddressSchema.optional(),
  permanent: postalAddressSchema.optional(),
});
export type EmployeeAddress = z.infer<typeof employeeAddressSchema>;

export const bankDetailsSchema = z.object({
  accountHolder: z.string().max(120).optional(),
  bankName: z.string().max(120).optional(),
  accountNumber: z.preprocess(
    blankToUndef,
    z.string().regex(/^\d{9,18}$/, "Account number must be 9 to 18 digits").optional(),
  ),
  ifsc: z.preprocess(
    (v) => (typeof v === "string" && v.trim() === "" ? undefined : typeof v === "string" ? v.trim().toUpperCase() : v),
    z.string().regex(/^[A-Z]{4}0[A-Z0-9]{6}$/, "Enter a valid 11-character IFSC (e.g. HDFC0001234)").optional(),
  ),
  branch: z.string().max(120).optional(),
});
export type BankDetails = z.infer<typeof bankDetailsSchema>;

/** 10-digit phone number (optional when blank/omitted). */
export const phoneSchema = z.preprocess(
  blankToUndef,
  z.string().regex(/^\d{10}$/, "Phone number must be exactly 10 digits").optional(),
);

export const createEmployeeSchema = z.object({
  employeeCode: z.preprocess(
    blankToUndef,
    z.string().regex(/^[A-Za-z0-9_-]{2,20}$/, "Code must be 2–20 letters, numbers, - or _").optional(),
  ),
  fullName: z.string().trim().min(2, "Full name must be at least 2 characters").max(120),
  workEmail: z.string().trim().email("Enter a valid work email address"),
  phone: phoneSchema,
  joiningDate: dateString,
  departmentId: z.string().optional(),
  designationId: z.string().optional(),
  managerId: z.string().optional(),
  employmentType: z.string().default("full_time"),
  /** Statutory overrides (null = company default) + TDS deducted YTD (HR-editable). */
  pfApplicable: z.boolean().nullable().optional(),
  esiApplicable: z.boolean().nullable().optional(),
  tdsApplicable: z.boolean().nullable().optional(),
  tdsDeductedYtd: z.number().nonnegative().max(999_999_999).optional(),
  emergencyContact: z
    .object({
      name: z.string().max(120).optional(),
      phone: phoneSchema,
      relationship: z.string().max(60).optional(),
    })
    .catchall(z.string())
    .optional(),
  address: employeeAddressSchema.optional(),
  bankDetails: bankDetailsSchema.optional(),
});
export type CreateEmployeeInput = z.infer<typeof createEmployeeSchema>;
export const updateEmployeeSchema = createEmployeeSchema.partial();
export type UpdateEmployeeInput = z.infer<typeof updateEmployeeSchema>;

export const salaryStructureSchema = z.object({
  effectiveFrom: dateString,
  components: z.object({
    basic: z.number().nonnegative().max(10_000_000),
    hra: z.number().nonnegative().max(10_000_000),
    allowances: z.array(z.object({ label: z.string(), amount: z.number().nonnegative().max(10_000_000) })).default([]),
    deductions: z.array(z.object({ label: z.string(), amount: z.number().nonnegative().max(10_000_000) })).default([]),
    variablePay: z.number().nonnegative().max(10_000_000).optional(),
  }),
});
export type SalaryStructureInput = z.infer<typeof salaryStructureSchema>;

export const importPreviewRowSchema = z.object({
  rowNumber: z.number(),
  data: z.record(z.string()),
  errors: z.array(z.object({ field: z.string(), message: z.string() })),
});
export type ImportPreviewRow = z.infer<typeof importPreviewRowSchema>;

// ── Attendance ─────────────────────────────────────────────────────────

export const attendancePolicySchema = z.object({
  name: z.string().min(1),
  workStart: z.string().regex(/^\d{2}:\d{2}$/),
  workEnd: z.string().regex(/^\d{2}:\d{2}$/),
  graceMinutes: z.number().int().min(0).max(120),
  weeklyOffs: z.array(z.number().int().min(0).max(6)),
  fullDayMinutes: z.number().int().min(60).max(1440),
  halfDayMinutes: z.number().int().min(30).max(1440),
  isDefault: z.boolean().optional(),
  officeLatitude: z.number().min(-90).max(90).nullable().optional(),
  officeLongitude: z.number().min(-180).max(180).nullable().optional(),
  geofenceRadiusMeters: z.number().int().min(50).max(5000).optional(),
  requireLocation: z.boolean().optional(),
});
export type AttendancePolicyInput = z.infer<typeof attendancePolicySchema>;

// ── Attendance anti-fraud ──

export const checkInSchema = z.object({
  latitude: z.number().min(-90).max(90).optional(),
  longitude: z.number().min(-180).max(180).optional(),
});
export type CheckInInput = z.infer<typeof checkInSchema>;

export const biometricDeviceSchema = z.object({
  name: z.string().min(1).max(80),
  status: z.enum(["active", "disabled"]).optional(),
});
export type BiometricDeviceInput = z.infer<typeof biometricDeviceSchema>;

export const biometricMappingSchema = z.object({
  deviceUserId: z.string().min(1).max(80),
  employeeId: z.string().min(1),
});
export type BiometricMappingInput = z.infer<typeof biometricMappingSchema>;

export const biometricPunchSchema = z.object({
  deviceUserId: z.string().min(1),
  timestamp: z.string().datetime(),
  type: z.enum(["in", "out"]),
});
export type BiometricPunchInput = z.infer<typeof biometricPunchSchema>;

// ── Work from home ──

export const wfhRequestSchema = z.object({
  date: dateString,
  reason: z.string().max(500).optional(),
});
export type WfhRequestInput = z.infer<typeof wfhRequestSchema>;

export const wfhDecideSchema = z.object({
  note: z.string().max(500).optional(),
});
export type WfhDecideInput = z.infer<typeof wfhDecideSchema>;

export const wfhDaySchema = z.object({
  date: dateString,
  note: z.string().max(200).optional(),
});
export type WfhDayInput = z.infer<typeof wfhDaySchema>;

export const correctAttendanceSchema = z.object({
  checkInAt: z.string().datetime().nullable().optional(),
  checkOutAt: z.string().datetime().nullable().optional(),
  status: z.enum(["present", "absent", "half_day", "on_leave", "weekly_off", "holiday"]).optional(),
  reason: z.string().min(3, "A reason is required for corrections"),
});
export type CorrectAttendanceInput = z.infer<typeof correctAttendanceSchema>;

// ── Leave ──────────────────────────────────────────────────────────────

export const applyLeaveSchema = z.object({
  leaveTypeId: z.string({ required_error: "Please select a leave type" }).min(1, "Please select a leave type"),
  fromDate: z
    .string({ required_error: "Start date is required" })
    .regex(/^\d{4}-\d{2}-\d{2}$/, "Start date is required"),
  toDate: z
    .string({ required_error: "End date is required" })
    .regex(/^\d{4}-\d{2}-\d{2}$/, "End date is required"),
  reason: z
    .string({ required_error: "Reason is required" })
    .trim()
    .min(3, "Please enter a reason (at least 3 characters)")
    .max(500, "Reason must be 500 characters or less"),
});
export type ApplyLeaveInput = z.infer<typeof applyLeaveSchema>;

export const decideLeaveSchema = z.object({
  decision: z.enum(["approved", "rejected"]),
  comment: z.string().max(500).optional(),
});
export type DecideLeaveInput = z.infer<typeof decideLeaveSchema>;

export const leaveTypeSchema = z.object({
  code: z.string().min(1).max(10),
  name: z.string().min(1),
  defaultDays: z.number().nonnegative().max(366),
  carryForward: z.boolean().default(false),
  maxCarryDays: z.number().nonnegative().max(366).nullable().optional(),
  isActive: z.boolean().default(true),
});
export type LeaveTypeInput = z.infer<typeof leaveTypeSchema>;

export const leaveAdjustmentSchema = z.object({
  leaveTypeId: z.string().min(1),
  year: z.number().int(),
  deltaDays: z.number().min(-366).max(366),
  entryType: z.enum(["allocation", "adjustment", "carry_forward"]).default("adjustment"),
  note: z.string().min(3),
});
export type LeaveAdjustmentInput = z.infer<typeof leaveAdjustmentSchema>;

// ── Payroll ────────────────────────────────────────────────────────────

export const payrollPeriodSchema = z.object({
  year: z.number().int().min(2020).max(2100),
  month: z.number().int().min(1).max(12),
});
export type PayrollPeriodInput = z.infer<typeof payrollPeriodSchema>;

export const payrollAdjustmentSchema = z.object({
  payrollRecordId: z.string().min(1),
  componentKey: z.string().min(1),
  label: z.string().min(1),
  amount: z.number().min(-999_999_999).max(999_999_999), // signed; negative reduces
  kind: z.enum(["earning", "deduction"]),
  reason: z.string().min(3),
});
export type PayrollAdjustmentInput = z.infer<typeof payrollAdjustmentSchema>;

// ── Billing ────────────────────────────────────────────────────────────

export const customerSchema = z.object({
  name: z.string().min(1),
  gstin: z.string().max(15).optional(),
  email: z.string().email().optional(),
  phone: phoneSchema,
  address: z.record(z.string()).optional(),
});
export type CustomerInput = z.infer<typeof customerSchema>;

export const invoiceItemSchema = z.object({
  description: z.string().min(1),
  quantity: z.number().positive().max(1_000_000),
  rate: z.number().nonnegative().max(100_000_000),
  taxRate: z.number().min(0).max(100).default(18),
});
export type InvoiceItemInput = z.infer<typeof invoiceItemSchema>;

export const createInvoiceSchema = z.object({
  customerId: z.string().min(1),
  // B8: optional — when omitted the API auto-generates <prefix>/<FY>/<seq>.
  invoiceNo: z.string().min(1).optional(),
  issueDate: dateString,
  dueDate: dateString,
  items: z.array(invoiceItemSchema).min(1),
  notes: z.string().optional(),
});
export type CreateInvoiceInput = z.infer<typeof createInvoiceSchema>;

export const invoicePaymentSchema = z.object({
  amount: z.number().positive().max(999_999_999),
  paidOn: dateString,
  method: z.string().default("bank_transfer"),
  reference: z.string().optional(),
});
export type InvoicePaymentInput = z.infer<typeof invoicePaymentSchema>;

export const createQuotationSchema = z.object({
  customerId: z.string().min(1),
  issueDate: dateString,
  validUntil: dateString,
  items: z.array(invoiceItemSchema).min(1),
  terms: z.string().max(2000).optional(),
  notes: z.string().optional(),
});
export type CreateQuotationInput = z.infer<typeof createQuotationSchema>;

export const quotationStatusSchema = z.object({
  status: z.enum(["sent", "accepted", "rejected", "expired"]),
});
export type QuotationStatusInput = z.infer<typeof quotationStatusSchema>;

// ── Admin ──────────────────────────────────────────────────────────────

export const departmentSchema = z.object({ name: z.string().min(1) });
export type DepartmentInput = z.infer<typeof departmentSchema>;

export const designationSchema = z.object({
  title: z.string().min(1),
  level: z.number().int().min(0).max(1000).default(0),
});
export type DesignationInput = z.infer<typeof designationSchema>;

export const holidaySchema = z.object({
  date: dateString,
  name: z.string().min(1),
  type: z.string().default("public"),
});
export type HolidayInput = z.infer<typeof holidaySchema>;

export const createUserSchema = z.object({
  email: z.string().email(),
  password: z.string().min(8),
  role: roleSchema,
  employeeId: z.string().optional(),
});
export type CreateUserInput = z.infer<typeof createUserSchema>;

// ── Payroll statutory settings & adjustments (review fixes, 2026-10-21) ──
// Appended only; earlier schemas above are untouched.

/** Company-level statutory defaults, stored at Company.settings.statutory. */
export const statutorySettingsSchema = z.object({
  pfApplicable: z.boolean().default(true),
  esiApplicable: z.boolean().default(true),
  ptApplicable: z.boolean().default(true),
  tdsApplicable: z.boolean().default(true),
  /** Per-state PT slabs are implemented (see payroll.calc PT table); an
   *  unimplemented state value fails payroll compute loudly instead of
   *  falling back to another state's slabs. */
  ptState: z.string().min(1).default("TN"),
});
export type StatutorySettings = z.infer<typeof statutorySettingsSchema>;

export const DEFAULT_STATUTORY_SETTINGS: StatutorySettings = {
  pfApplicable: true, esiApplicable: true, ptApplicable: true, tdsApplicable: true, ptState: "TN",
};

/** Resolve the statutory config compute() must use: company defaults,
 *  overridden per employee where the employee flag is non-null (null =
 *  "use company default"). pt has no per-employee override. */
export function resolveStatutory(
  companySettings: unknown,
  employee: { pfApplicable?: boolean | null; esiApplicable?: boolean | null; tdsApplicable?: boolean | null },
): { pf: boolean; esi: boolean; pt: boolean; tds: boolean; ptState: string } {
  const raw = (companySettings && typeof companySettings === "object"
    ? (companySettings as Record<string, unknown>).statutory : undefined) as
    | Partial<StatutorySettings> | undefined;
  const parsed = raw ? statutorySettingsSchema.partial().safeParse(raw) : null;
  const s = { ...DEFAULT_STATUTORY_SETTINGS, ...(parsed?.success ? parsed.data : {}) };
  return {
    pf: employee.pfApplicable ?? s.pfApplicable,
    esi: employee.esiApplicable ?? s.esiApplicable,
    pt: s.ptApplicable,
    tds: employee.tdsApplicable ?? s.tdsApplicable,
    ptState: s.ptState,
  };
}

/** Per-employee statutory overrides + TDS already deducted this FY.
 *  Added to the employee schemas so HR can edit them from the employment
 *  section; null flags mean "use company default". */
export const employeeStatutorySchema = z.object({
  pfApplicable: z.boolean().nullable().optional(),
  esiApplicable: z.boolean().nullable().optional(),
  tdsApplicable: z.boolean().nullable().optional(),
  tdsDeductedYtd: z.number().nonnegative().max(999_999_999).optional(),
});
export type EmployeeStatutoryInput = z.infer<typeof employeeStatutorySchema>;

/** Adjustment stored in PayrollAdjustment (survives recompute). Distinct
 *  from payrollAdjustmentSchema (legacy, keyed by payrollRecordId): this one
 *  is keyed by employeeId so it can be recorded before a record exists and
 *  re-applied by compute(). */
export const payrollAdjustmentCreateSchema = z.object({
  employeeId: z.string().min(1),
  componentKey: z.string().min(1),
  label: z.string().min(1),
  amount: z.number().min(-999_999_999).max(999_999_999),
  kind: z.enum(["earning", "deduction"]),
  note: z.string().max(500).optional(),
});
export type PayrollAdjustmentCreateInput = z.infer<typeof payrollAdjustmentCreateSchema>;

// ── Leave allocation helpers (pure; shared by API + backfill script) ──

/**
 * Pro-rated leave allocation for a joining employee.
 * monthsRemaining counts the joining month itself (join in March → 10
 * months: Mar–Dec), so allocation = defaultDays × monthsRemaining / 12.
 * ROUNDING RULE: rounded to 2 decimals (half-up via Math.round), matching
 * the LeaveLedger deltaDays Decimal(5,2) column — never more precision
 * than the column can store.
 */
export function proratedLeaveAllocation(defaultDays: number, joiningDateYmd: string): number {
  const month = Number(joiningDateYmd.slice(5, 7)); // 1–12
  const monthsRemaining = 13 - month;
  return Math.round(((defaultDays * monthsRemaining) / 12) * 100) / 100;
}

/** Group YYYY-MM-DD dates by calendar year, preserving date order. */
export function splitDatesByYear(dates: string[]): { year: number; dates: string[] }[] {
  const byYear = new Map<number, string[]>();
  for (const d of dates) {
    const year = Number(d.slice(0, 4));
    const list = byYear.get(year) ?? [];
    list.push(d);
    byYear.set(year, list);
  }
  return [...byYear.entries()].map(([year, ds]) => ({ year, dates: ds }));
}

// ── Review fixes (billing/biometric, 2026-10-21) ───────────────────────
// Billing prefixes live in Company.settings.billing:
//   { billing: { quotationPrefix: "ATQ", invoicePrefix: "ATL" } }
// (defaults shown; billing code falls back to them when unset).
export const billingSettingsSchema = z.object({
  quotationPrefix: z.string().min(1).max(10).optional(),
  invoicePrefix: z.string().min(1).max(10).optional(),
});
export type BillingSettingsInput = z.infer<typeof billingSettingsSchema>;

/**
 * Rollover amount for one employee + leave type: min(unused prior-year
 * balance, maxCarryDays when set, else unused), rounded to 2 decimals.
 * Returns 0 when the unused balance is not positive.
 */
export function rolloverCarry(unused: number, maxCarryDays: number | null | undefined): number {
  if (!(unused > 0)) return 0;
  const cap = maxCarryDays == null ? unused : maxCarryDays;
  return Math.round(Math.min(unused, cap) * 100) / 100;
}

// ── Security review fixes (2026-10-21, appended only — do not move) ─────
// Login with an optional companyCode (the company's slug): when supplied it
// must match the user's company, otherwise login returns 401. Absent = old
// behaviour. Kept separate from loginSchema so existing callers are untouched.
export const loginWithCompanySchema = loginSchema.extend({
  companyCode: z.string().min(1).optional(),
});
export type LoginWithCompanyInput = z.infer<typeof loginWithCompanySchema>;

/** Full login success: includes the forced-password-change flag. */
export interface LoginSuccessResponse {
  accessToken: string;
  user: AuthUser;
  mustChangePassword: boolean;
}

/** Step-up response when the user has MFA enabled: no tokens yet. */
export interface MfaChallengeResponse {
  mfaRequired: true;
  mfaToken: string;
}

export type LoginResultResponse = LoginSuccessResponse | MfaChallengeResponse;

export const changePasswordSchema = z.object({
  currentPassword: z.string().min(1),
  newPassword: z.string().min(8),
});
export type ChangePasswordInput = z.infer<typeof changePasswordSchema>;

export const forgotPasswordSchema = z.object({
  email: z.string().email(),
});
export type ForgotPasswordInput = z.infer<typeof forgotPasswordSchema>;

export const resetPasswordSchema = z.object({
  token: z.string().min(1),
  newPassword: z.string().min(8),
});
export type ResetPasswordInput = z.infer<typeof resetPasswordSchema>;

/** TOTP setup verification: the secret is only stored after a valid code. */
export const mfaSetupVerifySchema = z.object({
  secret: z.string().min(1),
  code: z.string().min(6).max(8),
});
export type MfaSetupVerifyInput = z.infer<typeof mfaSetupVerifySchema>;

export const mfaVerifySchema = z.object({
  mfaToken: z.string().min(1),
  code: z.string().min(1),
});
export type MfaVerifyInput = z.infer<typeof mfaVerifySchema>;

export const mfaDisableSchema = z.object({
  password: z.string().min(1),
  code: z.string().min(6).max(8),
});
export type MfaDisableInput = z.infer<typeof mfaDisableSchema>;

// ── Work Tracker (Phase 1: Sessions & Policy) ──────────────────────────

export const workSessionStatusSchema = z.enum(["active", "on_break", "stopped", "interrupted", "completed"]);
export type WorkSessionStatus = z.infer<typeof workSessionStatusSchema>;

export const workSessionStopReasonSchema = z.enum(["checkout", "cutoff", "manual", "interrupted"]);
export type WorkSessionStopReason = z.infer<typeof workSessionStopReasonSchema>;

const hhmmRegex = /^([01]\d|2[0-3]):[0-5]\d$/;

export const monitoringPolicySchema = z.object({
  enabled: z.boolean().default(true),
  workStart: z.string().regex(hhmmRegex, "Use HH:mm").default("09:30"),
  workEnd: z.string().regex(hhmmRegex, "Use HH:mm").default("18:00"),
  timezone: z.string().min(1).default("Asia/Kolkata"),
  idleThresholdMinutes: z.coerce.number().int().min(1).max(120).default(10),
  cutoffGraceMinutes: z.coerce.number().int().min(0).max(120).default(0),
  allowManualActivities: z.boolean().default(true),
  allowDesktopCollector: z.boolean().default(false),
  allowBrowserExtension: z.boolean().default(false),
  requireFieldPhoto: z.boolean().default(true),
  dataRetentionDays: z.coerce.number().int().min(7).max(3650).default(90),
});
export type MonitoringPolicyInput = z.infer<typeof monitoringPolicySchema>;

export const workSessionStartSchema = z.object({
  notes: z.string().max(500).optional(),
});
export type WorkSessionStartInput = z.infer<typeof workSessionStartSchema>;

export const workSessionStopSchema = z.object({
  reason: z.enum(["manual", "interrupted"]).default("manual"),
  notes: z.string().max(500).optional(),
});
export type WorkSessionStopInput = z.infer<typeof workSessionStopSchema>;

export const workSessionHeartbeatSchema = z.object({
  activeDeltaMinutes: z.coerce.number().int().min(0).max(15).default(0),
  idleDeltaMinutes: z.coerce.number().int().min(0).max(15).default(0),
});
export type WorkSessionHeartbeatInput = z.infer<typeof workSessionHeartbeatSchema>;

export const workSessionHistoryQuerySchema = paginationQuerySchema.extend({
  from: dateString.optional(),
  to: dateString.optional(),
});
export type WorkSessionHistoryQuery = z.infer<typeof workSessionHistoryQuerySchema>;

// ── Work Tracker (Phase 2: Activities, Breaks & Idle) ──────────────────

export const workActivityCategorySchema = z.enum([
  "development_programming",
  "debugging_testing",
  "research_analysis",
  "client_call",
  "internal_team_discussion",
  "external_meeting",
  "document_reading_review",
  "documentation_report_preparation",
  "video_editing",
  "graphic_design",
  "excel_data_entry",
  "telecalling",
  "marketing_lead_generation",
  "field_visit",
  "training_learning",
  "administrative_work",
  "other",
]);
export type WorkActivityCategory = z.infer<typeof workActivityCategorySchema>;

export const WORK_ACTIVITY_LABELS: Record<WorkActivityCategory, string> = {
  development_programming: "Development / Programming",
  debugging_testing: "Debugging / Testing",
  research_analysis: "Research / Analysis",
  client_call: "Client Call",
  internal_team_discussion: "Internal Team Discussion",
  external_meeting: "External Meeting",
  document_reading_review: "Document Reading / Review",
  documentation_report_preparation: "Documentation / Report Preparation",
  video_editing: "Video Editing",
  graphic_design: "Graphic Design",
  excel_data_entry: "Excel / Data Entry",
  telecalling: "Telecalling",
  marketing_lead_generation: "Marketing / Lead Generation",
  field_visit: "Field Visit",
  training_learning: "Training / Learning",
  administrative_work: "Administrative Work",
  other: "Other",
};

export const workBreakCategorySchema = z.enum(["tea", "lunch", "personal", "other"]);
export type WorkBreakCategory = z.infer<typeof workBreakCategorySchema>;

export const WORK_BREAK_LABELS: Record<WorkBreakCategory, string> = {
  tea: "Tea break",
  lunch: "Lunch break",
  personal: "Personal break",
  other: "Other",
};

export const idleClassificationSchema = z.enum(["unclassified", "idle", "break", "offline_work"]);
export type IdleClassification = z.infer<typeof idleClassificationSchema>;

export const createWorkActivitySchema = z.object({
  category: workActivityCategorySchema,
  description: z.string().trim().min(2).max(300),
  notes: z.string().max(1000).optional(),
  taskId: z.string().min(1).optional(),
  customerId: z.string().min(1).optional(),
  projectName: z.string().max(150).optional(),
  mode: z.enum(["live", "manual"]).default("live"),
  startedAt: z.string().datetime().optional(),
  endedAt: z.string().datetime().optional(),
  durationMinutes: z.coerce.number().int().min(1).max(720).optional(),
});
export type CreateWorkActivityInput = z.infer<typeof createWorkActivitySchema>;

export const updateWorkActivitySchema = z.object({
  category: workActivityCategorySchema.optional(),
  description: z.string().trim().min(2).max(300).optional(),
  notes: z.string().max(1000).optional(),
  projectName: z.string().max(150).optional(),
});
export type UpdateWorkActivityInput = z.infer<typeof updateWorkActivitySchema>;

export const startBreakSchema = z.object({
  category: workBreakCategorySchema,
  note: z.string().max(300).optional(),
});
export type StartBreakInput = z.infer<typeof startBreakSchema>;

export const classifyIdleSchema = z.object({
  classification: idleClassificationSchema,
  note: z.string().max(300).optional(),
});
export type ClassifyIdleInput = z.infer<typeof classifyIdleSchema>;

// ── Work Tracker (Phase 3: Task Management) ────────────────────────────

export const workTaskPrioritySchema = z.enum(["low", "medium", "high", "urgent"]);
export type WorkTaskPriority = z.infer<typeof workTaskPrioritySchema>;

export const workTaskStatusSchema = z.enum(["todo", "in_progress", "paused", "in_review", "approved", "rejected"]);
export type WorkTaskStatus = z.infer<typeof workTaskStatusSchema>;

export const createWorkTaskSchema = z.object({
  title: z.string().trim().min(2).max(200),
  description: z.string().max(2000).optional(),
  assignedToId: z.string().min(1),
  priority: workTaskPrioritySchema.default("medium"),
  dueDate: dateString.optional(),
  estimatedMinutes: z.coerce.number().int().min(5).max(10000).default(60),
  customerId: z.string().min(1).optional(),
  projectName: z.string().max(150).optional(),
});
export type CreateWorkTaskInput = z.infer<typeof createWorkTaskSchema>;

export const updateWorkTaskSchema = z.object({
  title: z.string().trim().min(2).max(200).optional(),
  description: z.string().max(2000).optional(),
  priority: workTaskPrioritySchema.optional(),
  dueDate: dateString.nullable().optional(),
  estimatedMinutes: z.coerce.number().int().min(5).max(10000).optional(),
  progressNotes: z.string().max(2000).optional(),
  deliverableUrl: z.string().url().max(500).or(z.literal("")).optional(),
});
export type UpdateWorkTaskInput = z.infer<typeof updateWorkTaskSchema>;

export const completeWorkTaskSchema = z.object({
  progressNotes: z.string().max(2000).optional(),
  deliverableUrl: z.string().url().max(500).or(z.literal("")).optional(),
});
export type CompleteWorkTaskInput = z.infer<typeof completeWorkTaskSchema>;

export const reviewWorkTaskSchema = z.object({
  decision: z.enum(["approved", "rejected"]),
  reviewNote: z.string().max(1000).optional(),
});
export type ReviewWorkTaskInput = z.infer<typeof reviewWorkTaskSchema>;

export const listWorkTasksQuerySchema = paginationQuerySchema.extend({
  status: workTaskStatusSchema.optional(),
  assignedToId: z.string().optional(),
});
export type ListWorkTasksQuery = z.infer<typeof listWorkTasksQuerySchema>;

// ── Work Tracker (Phase 4: Field Work & Visits) ────────────────────────

export const fieldVisitStatusSchema = z.enum(["planned", "active", "completed", "cancelled"]);
export type FieldVisitStatus = z.infer<typeof fieldVisitStatusSchema>;

export const createFieldVisitSchema = z.object({
  customerId: z.string().min(1),
  visitDate: dateString.optional(),
  notes: z.string().max(1000).optional(),
  clientSyncId: z.string().min(8).max(120).optional(),
});
export type CreateFieldVisitInput = z.infer<typeof createFieldVisitSchema>;

export const startFieldVisitSchema = z.object({
  latitude: z.number().min(-90).max(90).optional(),
  longitude: z.number().min(-180).max(180).optional(),
  accuracy: z.number().min(0).max(50000).optional(),
  gpsExceptionReason: z.string().max(300).optional(),
  notes: z.string().max(1000).optional(),
});
export type StartFieldVisitInput = z.infer<typeof startFieldVisitSchema>;

export const endFieldVisitSchema = z.object({
  latitude: z.number().min(-90).max(90).optional(),
  longitude: z.number().min(-180).max(180).optional(),
  accuracy: z.number().min(0).max(50000).optional(),
  gpsExceptionReason: z.string().max(300).optional(),
  notes: z.string().max(1000).optional(),
  interactionSummary: z.string().max(2000).optional(),
});
export type EndFieldVisitInput = z.infer<typeof endFieldVisitSchema>;

export const listFieldVisitsQuerySchema = paginationQuerySchema.extend({
  date: dateString.optional(),
  employeeId: z.string().optional(),
  status: fieldVisitStatusSchema.optional(),
});
export type ListFieldVisitsQuery = z.infer<typeof listFieldVisitsQuerySchema>;

// ── Work Tracker (Phase 5: Optional Collector & App Rules) ─────────────

export const appClassificationSchema = z.enum(["work", "personal", "restricted"]);
export type AppClassification = z.infer<typeof appClassificationSchema>;

export const registerDeviceSchema = z.object({
  deviceName: z.string().trim().min(2).max(120),
  platform: z.enum(["windows", "browser_extension"]),
});
export type RegisterDeviceInput = z.infer<typeof registerDeviceSchema>;

export const upsertAppRuleSchema = z.object({
  pattern: z.string().trim().min(2).max(150),
  displayName: z.string().trim().min(2).max(150),
  classification: appClassificationSchema,
});
export type UpsertAppRuleInput = z.infer<typeof upsertAppRuleSchema>;

export const collectorUsageItemSchema = z.object({
  appOrDomain: z.string().trim().min(1).max(150),
  startedAt: z.string().datetime(),
  endedAt: z.string().datetime(),
  idleMinutes: z.coerce.number().int().min(0).max(720).default(0),
});

export const collectorUsageBatchSchema = z.object({
  source: z.enum(["desktop_agent", "browser_extension"]),
  items: z.array(collectorUsageItemSchema).min(1).max(50),
});
export type CollectorUsageBatchInput = z.infer<typeof collectorUsageBatchSchema>;

// ── Work Tracker (Phase 6: Overtime & Management Reports) ──────────────

export const overtimeTypeSchema = z.enum(["pre_approved", "employee_initiated", "unplanned_client"]);
export type OvertimeType = z.infer<typeof overtimeTypeSchema>;

export const overtimeStatusSchema = z.enum(["pending", "approved", "rejected"]);
export type OvertimeStatus = z.infer<typeof overtimeStatusSchema>;

export const createOvertimeRequestSchema = z.object({
  workDate: dateString.optional(),
  startedAt: z.string().datetime(),
  endedAt: z.string().datetime(),
  type: overtimeTypeSchema.default("employee_initiated"),
  reason: z.string().trim().min(3).max(500),
  taskId: z.string().min(1).optional(),
  customerId: z.string().min(1).optional(),
  projectName: z.string().max(150).optional(),
});
export type CreateOvertimeRequestInput = z.infer<typeof createOvertimeRequestSchema>;

export const decideOvertimeSchema = z.object({
  decision: z.enum(["approved", "rejected"]),
  payableApproved: z.boolean().default(false),
  decisionNote: z.string().max(500).optional(),
});
export type DecideOvertimeInput = z.infer<typeof decideOvertimeSchema>;

export const listOvertimeQuerySchema = paginationQuerySchema.extend({
  status: overtimeStatusSchema.optional(),
  employeeId: z.string().optional(),
});
export type ListOvertimeQuery = z.infer<typeof listOvertimeQuerySchema>;

export const workTrackerReportsQuerySchema = z.object({
  date: dateString.optional(),
  departmentId: z.string().optional(),
  employeeId: z.string().optional(),
  category: workActivityCategorySchema.optional(),
});
export type WorkTrackerReportsQuery = z.infer<typeof workTrackerReportsQuerySchema>;

/** Converts YYYY-MM-DD + HH:mm in an IANA timezone (DST-safe) to a UTC ISO string. */
export function zonedLocalToIso(ymd: string, hm: string, timeZone: string): string {
  const [Y, M, D] = ymd.split("-").map(Number);
  const [h, m] = hm.split(":").map(Number);
  const base = Date.UTC(Y, M - 1, D, h, m);
  let guess = base;
  for (let i = 0; i < 4; i++) {
    const parts = new Intl.DateTimeFormat("en-US", {
      timeZone,
      hour12: false,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    }).formatToParts(new Date(guess));
    const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "0";
    const asUtc = Date.UTC(+get("year"), +get("month") - 1, +get("day"), (+get("hour")) % 24, +get("minute"), +get("second"));
    guess = base - (asUtc - guess);
  }
  return new Date(guess).toISOString();
}
