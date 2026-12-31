"use client";

import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { useRouter } from "next/navigation";
import { useForm, type FieldErrors } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import {
  Briefcase,
  Check,
  ChevronLeft,
  ChevronRight,
  ClipboardCheck,
  Copy,
  Landmark,
  MapPin,
  Pencil,
  User,
  type LucideIcon,
} from "lucide-react";
import {
  createEmployeeSchema,
  type CreateEmployeeInput,
  type PostalAddress,
} from "@hrms/shared";
import { apiGet, apiPost, ApiError } from "@/lib/api";
import { useAuth } from "@/context/AuthContext";
import { useToast } from "@/components/ui/Toast";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Dialog } from "@/components/ui/Dialog";
import { Input } from "@/components/ui/Input";
import { Select } from "@/components/ui/Select";
import { FormField } from "@/components/ui/FormField";
import { PageHeader } from "@/components/ui/PageHeader";
import { PageSkeleton } from "@/components/ui/Skeleton";
import { formatDate, prettify, todayInTZ, DEFAULT_TZ } from "@/lib/format";
import { cn } from "@/lib/cn";
import {
  AddressFields,
  BankDetailsFields,
  EMPLOYMENT_TYPES,
  StatutoryFields,
  useEmployeeLookups,
  cleanEmployeePayload,
} from "../employee-form";

interface CreatedLogin {
  name: string;
  email: string;
  temporaryPassword: string;
  employeeId?: string;
}

interface StepDef {
  title: string;
  description: string;
  icon: LucideIcon;
}

const STEPS: StepDef[] = [
  { title: "Personal Information", description: "Basic contact and identity details", icon: User },
  { title: "Employment Details", description: "Role, department and reporting structure", icon: Briefcase },
  { title: "Address", description: "Current and permanent address", icon: MapPin },
  { title: "Banking", description: "Bank account for salary payment", icon: Landmark },
  { title: "Review & Finish", description: "Final check before adding to the system", icon: ClipboardCheck },
];

const LAST_STEP = STEPS.length - 1;

/** Which step each top-level field belongs to (used to jump back on submit errors). */
const FIELD_STEP: Record<string, number> = {
  fullName: 0,
  employeeCode: 0,
  workEmail: 0,
  phone: 0,
  joiningDate: 0,
  departmentId: 1,
  designationId: 1,
  managerId: 1,
  employmentType: 1,
  pfApplicable: 1,
  esiApplicable: 1,
  tdsApplicable: 1,
  tdsDeductedYtd: 1,
  address: 2,
  bankDetails: 3,
  emergencyContact: 0,
};

const PIN_RE = /^\d{6}$/;
const IFSC_RE = /^[A-Z]{4}0[A-Z0-9]{6}$/i;

const emptyAddress: PostalAddress = { line: "", city: "", state: "", pin: "" };

function addressLines(a?: PostalAddress | null): string[] {
  if (!a) return [];
  const cityState = [a.city, a.state].filter((s) => s && s.trim() !== "").join(", ");
  const second = a.pin ? (cityState ? `${cityState} — ${a.pin}` : a.pin) : cityState;
  return [a.line, second].filter((s): s is string => !!s && s.trim() !== "");
}

function ReviewItem({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div>
      <p className="text-xs font-medium uppercase tracking-wide text-faint">{label}</p>
      <p className="mt-1 text-sm text-ink">{value ?? "—"}</p>
    </div>
  );
}

function ReviewSection({
  title,
  stepIndex,
  onEdit,
  children,
}: {
  title: string;
  stepIndex: number;
  onEdit: (step: number) => void;
  children: React.ReactNode;
}) {
  return (
    <div className="border-b border-line pb-5 last:border-b-0 last:pb-0">
      <div className="mb-3 flex items-center justify-between">
        <h3 className="text-sm font-semibold text-inksoft">{title}</h3>
        <Button type="button" variant="ghost" size="sm" onClick={() => onEdit(stepIndex)}>
          <Pencil className="h-3.5 w-3.5" /> Edit
        </Button>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">{children}</div>
    </div>
  );
}

export default function NewEmployeePage() {
  const router = useRouter();
  const { user } = useAuth();
  const { toast } = useToast();
  const lookups = useEmployeeLookups();
  const tz = user?.companyTimezone || DEFAULT_TZ;

  const [step, setStep] = useState(0);
  const [sameAddress, setSameAddress] = useState(false);
  const [addBankLater, setAddBankLater] = useState(false);
  const [checkingStep, setCheckingStep] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [reviewReady, setReviewReady] = useState(false);
  const [createdLogin, setCreatedLogin] = useState<CreatedLogin | null>(null);
  const [copied, setCopied] = useState(false);
  const reviewHeadingRef = useRef<HTMLDivElement>(null);

  const {
    register,
    handleSubmit,
    trigger,
    getValues,
    setError,
    clearErrors,
    setValue,
    setFocus,
    watch,
    formState: { errors },
  } = useForm<CreateEmployeeInput>({
    resolver: zodResolver(createEmployeeSchema),
    defaultValues: {
      employmentType: "full_time",
      pfApplicable: null,
      esiApplicable: null,
      tdsApplicable: null,
      tdsDeductedYtd: 0,
      phone: "",
      joiningDate: todayInTZ(tz),
      address: {
        current: { ...emptyAddress },
        permanent: { ...emptyAddress },
      },
      bankDetails: { accountHolder: "", bankName: "", accountNumber: "", ifsc: "", branch: "" },
    },
  });

  useEffect(() => {
    let active = true;
    apiGet<{ employeeCode: string }>("/employees/next-code")
      .then((res) => {
        if (active && res.employeeCode && !getValues("employeeCode")) {
          setValue("employeeCode", res.employeeCode);
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [getValues, setValue]);

  useEffect(() => {
    if (lookups.loading) return;
    if (step === LAST_STEP) {
      setReviewReady(false);
      const timer = setTimeout(() => setReviewReady(true), 300);
      const frame = requestAnimationFrame(() => reviewHeadingRef.current?.focus());
      return () => {
        clearTimeout(timer);
        cancelAnimationFrame(frame);
      };
    }
    setReviewReady(false);
    const id = requestAnimationFrame(() => {
      if (step === 0) setFocus("fullName");
      else if (step === 1) setFocus("departmentId");
      else if (step === 2) setFocus("address.current.line");
      else if (step === 3) setFocus("bankDetails.accountHolder");
    });
    return () => cancelAnimationFrame(id);
  }, [step, lookups.loading, setFocus]);

  /** Step-3 gate: any PIN that is filled in must be exactly 6 digits. */
  const validatePins = (): boolean => {
    let ok = true;
    const check = (path: "address.current.pin" | "address.permanent.pin", value?: string) => {
      if (value && value.trim() !== "" && !PIN_RE.test(value.trim())) {
        setError(path, { type: "manual", message: "Enter a valid 6-digit PIN code" });
        ok = false;
      } else {
        clearErrors(path);
      }
    };
    const values = getValues();
    check("address.current.pin", values.address?.current?.pin);
    if (sameAddress) clearErrors("address.permanent.pin");
    else check("address.permanent.pin", values.address?.permanent?.pin);
    return ok;
  };

  /** Step-4 gate: skip when fresher toggle is on; otherwise validate account number & IFSC format. */
  const validateBanking = async (): Promise<boolean> => {
    if (addBankLater) {
      clearErrors("bankDetails");
      return true;
    }
    const ok = await trigger(["bankDetails.accountNumber", "bankDetails.ifsc"]);
    const ifsc = getValues("bankDetails.ifsc");
    if (ifsc && ifsc.trim() !== "" && !IFSC_RE.test(ifsc.trim())) {
      setError("bankDetails.ifsc", {
        type: "manual",
        message: "Enter a valid 11-character IFSC (e.g. HDFC0001234)",
      });
      return false;
    }
    return ok;
  };

  const goNext = async () => {
    if (step === 0) {
      const ok = await trigger(["fullName", "employeeCode", "workEmail", "phone", "joiningDate"]);
      if (!ok) return;
      const values = getValues();
      setCheckingStep(true);
      try {
        const avail = await apiGet<{ emailTaken: boolean; phoneTaken: boolean; codeTaken: boolean }>(
          "/employees/check-availability",
          {
            email: values.workEmail?.trim(),
            phone: values.phone?.trim() || undefined,
            employeeCode: values.employeeCode?.trim() || undefined,
          },
        );
        let conflict = false;
        if (avail.codeTaken) {
          setError("employeeCode", { type: "manual", message: "Employee code already exists" });
          conflict = true;
        }
        if (avail.emailTaken) {
          setError("workEmail", { type: "manual", message: "An employee or login with this email already exists" });
          conflict = true;
        }
        if (avail.phoneTaken) {
          setError("phone", { type: "manual", message: "An employee with this phone number already exists" });
          conflict = true;
        }
        if (conflict) {
          toast("Duplicate employee code, email, or phone number found", "error");
          return;
        }
      } catch {
        // Fallback to server-side check on submit if availability check fails transiently
      } finally {
        setCheckingStep(false);
      }
    }
    if (step === 1) {
      let ok = true;
      const values = getValues();
      if (!values.departmentId) {
        setError("departmentId", { type: "manual", message: "Department is required" });
        ok = false;
      } else clearErrors("departmentId");
      if (!values.designationId) {
        setError("designationId", { type: "manual", message: "Designation is required" });
        ok = false;
      } else clearErrors("designationId");
      if (!ok) {
        toast("Please select department and designation", "error");
        return;
      }
    }
    if (step === 2 && !validatePins()) return;
    if (step === 3 && !(await validateBanking())) return;
    setStep((s) => Math.min(s + 1, LAST_STEP));
  };

  const handleFormKeyDown = (e: KeyboardEvent<HTMLFormElement>) => {
    if (e.altKey && e.key === "ArrowRight" && step < LAST_STEP) {
      e.preventDefault();
      void goNext();
      return;
    }
    if (e.altKey && e.key === "ArrowLeft" && step > 0) {
      e.preventDefault();
      setStep((s) => Math.max(s - 1, 0));
      return;
    }
  };

  const handleStepKeyDown = (e: KeyboardEvent<HTMLButtonElement>) => {
    if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
    e.preventDefault();
    const list = e.currentTarget.closest("ol");
    if (!list) return;
    const buttons = Array.from(list.querySelectorAll<HTMLButtonElement>("button:not(:disabled)"));
    const pos = buttons.indexOf(e.currentTarget);
    if (pos === -1) return;
    const nextPos = e.key === "ArrowDown" ? (pos + 1) % buttons.length : (pos - 1 + buttons.length) % buttons.length;
    buttons[nextPos]?.focus();
  };

  const onInvalid = (errs: FieldErrors<CreateEmployeeInput>) => {
    const steps = Object.keys(errs).map((k) => FIELD_STEP[k] ?? 0);
    if (steps.length > 0) setStep(Math.min(...steps));
    toast("Please fix the highlighted fields", "error");
  };

  const onSubmit = async (values: CreateEmployeeInput) => {
    // Pressing Enter mid-wizard advances instead of submitting early;
    // also guard against key/click bleed-through right as Review step mounts.
    if (step < LAST_STEP) {
      void goNext();
      return;
    }
    if (!reviewReady) return;
    setSubmitting(true);
    try {
      const assembled: CreateEmployeeInput = {
        ...values,
        address: sameAddress
          ? {
              ...(values.address ?? {}),
              permanent: { ...(values.address?.current ?? {}) },
            }
          : values.address,
        bankDetails: addBankLater ? undefined : values.bankDetails,
      };
      const res = await apiPost<{
        employee?: { id: string };
        id?: string;
        login?: { email: string; temporaryPassword: string } | null;
      }>("/employees", cleanEmployeePayload(assembled));
      const id = res.employee?.id ?? res.id;
      if (res.login) {
        setCopied(false);
        setCreatedLogin({
          name: values.fullName,
          email: res.login.email,
          temporaryPassword: res.login.temporaryPassword,
          employeeId: id,
        });
        return;
      }
      toast(`Employee ${values.fullName} added`, "success");
      router.push(id ? `/employees/${id}` : "/employees");
    } catch (e) {
      toast(e instanceof ApiError ? e.message : "Failed to add employee", "error");
    } finally {
      setSubmitting(false);
    }
  };

  const closeLoginDialog = () => {
    const id = createdLogin?.employeeId;
    setCreatedLogin(null);
    router.push(id ? `/employees/${id}` : "/employees");
  };

  const copyLogin = async () => {
    if (!createdLogin) return;
    try {
      await navigator.clipboard.writeText(
        `Login email: ${createdLogin.email}\nTemporary password: ${createdLogin.temporaryPassword}`,
      );
      setCopied(true);
      toast("Login details copied", "success");
    } catch {
      toast("Copy failed — please note the details down", "error");
    }
  };

  if (lookups.loading) return <PageSkeleton />;

  const StepIcon = STEPS[step].icon;
  const review = watch();
  const deptName = lookups.departments.find((d) => d.id === review.departmentId)?.name;
  const desigName = lookups.designations.find((d) => d.id === review.designationId)?.title;
  const manager = lookups.managers.find((m) => m.id === review.managerId);
  const currentLines = addressLines(review.address?.current);
  const permanentLines = addressLines(sameAddress ? review.address?.current : review.address?.permanent);

  return (
    <div>
      <PageHeader
        title="Add employee"
        description="Create a new employee record in five quick steps. If a login is created, you'll get the sign-in details to share with them."
        backHref="/employees"
      />

      {/* Mobile step indicator */}
      <Card variant="charcoal" className="mb-4 px-4 py-3.5 lg:hidden">
        <div className="flex items-center justify-between gap-3">
          <p className="text-sm font-medium text-white">
            Step {step + 1} of {STEPS.length} · <span className="text-sky-300">{STEPS[step].title}</span>
          </p>
          <div className="flex shrink-0 gap-1.5">
            {STEPS.map((s, i) => (
              <span
                key={s.title}
                className={cn(
                  "h-1.5 w-4 rounded-full transition-colors",
                  i < step ? "bg-accent" : i === step ? "bg-white" : "bg-white/20",
                )}
              />
            ))}
          </div>
        </div>
      </Card>

      <form onSubmit={handleSubmit(onSubmit, onInvalid)} onKeyDown={handleFormKeyDown}>
        <div className="grid items-start gap-6 lg:grid-cols-[310px_1fr]">
          {/* Step rail (desktop — Crextio dark charcoal & gold rail) */}
          <Card variant="charcoal" className="hidden p-3.5 lg:sticky lg:top-20 lg:block">
            <div className="mb-3 px-2 pt-1">
              <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-white/50">
                Onboarding steps
              </p>
            </div>
            <ol className="space-y-1.5">
              {STEPS.map((s, i) => {
                const done = i < step;
                const current = i === step;
                const Icon = s.icon;
                return (
                  <li key={s.title}>
                    <button
                      type="button"
                      disabled={i > step}
                      aria-current={current ? "step" : undefined}
                      onClick={() => setStep(i)}
                      onKeyDown={handleStepKeyDown}
                      className={cn(
                        "flex w-full items-start gap-3 rounded-2xl px-3 py-3 text-left transition-colors duration-150",
                        "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-300",
                        current && "bg-white/15 ring-1 ring-white/20",
                        !current && i <= step && "hover:bg-white/10",
                        i > step && "cursor-default",
                      )}
                    >
                      <span
                        className={cn(
                          "flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-sm font-semibold transition-all",
                          done && "bg-accent text-white",
                          current && "bg-accent text-white ring-4 ring-accent/30",
                          !done && !current && "border border-white/30 text-white/85",
                        )}
                      >
                        {done ? <Check className="h-4 w-4" /> : i + 1}
                      </span>
                      <span className="min-w-0">
                        <span
                          className={cn(
                            "flex items-center gap-1.5 text-sm font-semibold",
                            current ? "text-white" : done ? "text-white" : "text-white/90",
                          )}
                        >
                          <Icon className="h-4 w-4 shrink-0" />
                          {s.title}
                        </span>
                        <span className={cn("mt-0.5 block text-xs leading-relaxed", current ? "text-white/85" : "text-white/70")}>
                          {s.description}
                        </span>
                      </span>
                    </button>
                  </li>
                );
              })}
            </ol>
          </Card>

          {/* Step content */}
          <Card className="p-5 md:p-6">
            <div ref={reviewHeadingRef} tabIndex={-1} className="mb-5 flex items-start justify-between gap-4 focus:outline-none">
              <div className="flex items-center gap-3">
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-accent-soft text-accent-ink">
                  <StepIcon className="h-5 w-5" />
                </span>
                <div>
                  <h2 className="text-base font-semibold tracking-tight text-ink">{STEPS[step].title}</h2>
                  <p className="text-sm text-muted">{STEPS[step].description}</p>
                </div>
              </div>
              <span className="shrink-0 rounded-full border border-line bg-soft px-3 py-1 text-[11px] font-semibold uppercase tracking-[0.12em] text-muted">
                Step {step + 1} of {STEPS.length}
              </span>
            </div>

            {step === 0 && (
              <div className="grid gap-4 sm:grid-cols-2">
                <FormField label="Full name" required error={errors.fullName?.message}>
                  <Input {...register("fullName")} placeholder="e.g. Priya Raman" />
                </FormField>
                <FormField label="Employee code" hint="Auto-generated (editable)" error={errors.employeeCode?.message}>
                  <Input {...register("employeeCode")} placeholder="Auto-generated (e.g. EMP001)" />
                </FormField>
                <FormField label="Work email" required error={errors.workEmail?.message}>
                  <Input {...register("workEmail")} type="email" placeholder="priya@company.com" />
                </FormField>
                <FormField label="Phone" error={errors.phone?.message}>
                  <Input {...register("phone")} inputMode="numeric" maxLength={10} placeholder="9876543210" />
                </FormField>
                <FormField label="Joining date" required error={errors.joiningDate?.message}>
                  <Input {...register("joiningDate")} type="date" />
                </FormField>
              </div>
            )}

            {step === 1 && (
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="sm:col-span-2 rounded-2xl border border-line bg-canvas-warm/70 px-3.5 py-2 text-xs text-muted">
                  Single-branch mode: all employees are assigned to the primary company location.
                </div>
                <FormField label="Department" required error={errors.departmentId?.message}>
                  <Select {...register("departmentId")} disabled={lookups.loading}>
                    <option value="">Select department…</option>
                    {lookups.departments.map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.name}
                      </option>
                    ))}
                  </Select>
                </FormField>
                <FormField label="Designation" required error={errors.designationId?.message}>
                  <Select {...register("designationId")} disabled={lookups.loading}>
                    <option value="">Select designation…</option>
                    {lookups.designations.map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.title}
                      </option>
                    ))}
                  </Select>
                </FormField>
                <FormField label="Reporting manager" error={errors.managerId?.message}>
                  <Select {...register("managerId")} disabled={lookups.loading}>
                    <option value="">No manager</option>
                    {lookups.managers.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.fullName} ({m.employeeCode})
                      </option>
                    ))}
                  </Select>
                </FormField>
                <FormField label="Employment type" error={errors.employmentType?.message}>
                  <Select {...register("employmentType")}>
                    {EMPLOYMENT_TYPES.map((t) => (
                      <option key={t} value={t}>
                        {prettify(t)}
                      </option>
                    ))}
                  </Select>
                </FormField>
                <StatutoryFields
                  register={register}
                  errors={errors}
                  statutoryDefaults={lookups.statutoryDefaults}
                />
              </div>
            )}

            {step === 2 && (
              <div>
                <h3 className="mb-3 text-sm font-semibold text-inksoft">Current address</h3>
                <AddressFields register={register} errors={errors} which="current" />
                <label className="mt-5 flex cursor-pointer items-center gap-2 text-sm text-inksoft">
                  <input
                    type="checkbox"
                    checked={sameAddress}
                    onChange={(e) => setSameAddress(e.target.checked)}
                    className="h-4 w-4 rounded border-line accent-charcoal focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ink focus-visible:ring-offset-2"
                  />
                  Permanent address is the same as current
                </label>
                {!sameAddress && (
                  <div className="mt-6">
                    <h3 className="mb-3 text-sm font-semibold text-inksoft">Permanent address</h3>
                    <AddressFields register={register} errors={errors} which="permanent" />
                  </div>
                )}
              </div>
            )}

            {step === 3 && (
              <div className="space-y-4">
                <label className="flex cursor-pointer items-start gap-2.5 rounded-2xl border border-line bg-soft/70 px-4 py-3 text-sm text-inksoft">
                  <input
                    type="checkbox"
                    checked={addBankLater}
                    onChange={(e) => {
                      const checked = e.target.checked;
                      setAddBankLater(checked);
                      if (checked) {
                        setValue("bankDetails", {
                          accountHolder: "",
                          bankName: "",
                          accountNumber: "",
                          ifsc: "",
                          branch: "",
                        });
                        clearErrors("bankDetails");
                      }
                    }}
                    className="mt-0.5 h-4 w-4 rounded border-line accent-accent"
                  />
                  <span>
                    <span className="block font-medium text-ink">
                      Skip for now (Fresher / Bank account not opened yet)
                    </span>
                    <span className="block text-xs text-muted">
                      You can add salary bank details anytime later from the Employee Profile before payroll.
                    </span>
                  </span>
                </label>
                {!addBankLater && <BankDetailsFields register={register} errors={errors} />}
              </div>
            )}

            {step === 4 && (
              <div className="space-y-5">
                {(() => {
                  const missing: string[] = [];
                  if (!review.managerId) missing.push("Reporting manager");
                  if (currentLines.length === 0) missing.push("Current address");
                  if (
                    addBankLater ||
                    (!review.bankDetails?.accountNumber && !review.bankDetails?.ifsc)
                  ) {
                    missing.push("Salary bank account (pending)");
                  }
                  if (missing.length === 0) return null;
                  return (
                    <div className="rounded-2xl border border-warning/40 bg-warning-soft px-4 py-3 text-xs text-inksoft">
                      <span className="font-semibold text-ink">Optional details skipped: </span>
                      {missing.join(" · ")}. You can complete these later from the Employee Profile.
                    </div>
                  );
                })()}
                <ReviewSection title="Personal" stepIndex={0} onEdit={setStep}>
                  <ReviewItem label="Full name" value={review.fullName || "—"} />
                  <ReviewItem label="Employee code" value={review.employeeCode || "—"} />
                  <ReviewItem label="Work email" value={review.workEmail || "—"} />
                  <ReviewItem label="Phone" value={review.phone || "—"} />
                  <ReviewItem
                    label="Joining date"
                    value={review.joiningDate ? formatDate(review.joiningDate) : "—"}
                  />
                </ReviewSection>
                <ReviewSection title="Employment" stepIndex={1} onEdit={setStep}>
                  <ReviewItem label="Department" value={deptName ?? "—"} />
                  <ReviewItem label="Designation" value={desigName ?? "—"} />
                  <ReviewItem
                    label="Reporting manager"
                    value={manager ? `${manager.fullName} (${manager.employeeCode})` : "—"}
                  />
                  <ReviewItem
                    label="Employment type"
                    value={review.employmentType ? prettify(review.employmentType) : "—"}
                  />
                  <ReviewItem
                    label="PF applicable"
                    value={
                      review.pfApplicable === null || review.pfApplicable === undefined
                        ? lookups.statutoryDefaults
                          ? `Company default (${lookups.statutoryDefaults.pfApplicable ? "Yes" : "No"})`
                          : "Company default"
                        : review.pfApplicable
                          ? "Yes"
                          : "No"
                    }
                  />
                  <ReviewItem
                    label="ESI applicable"
                    value={
                      review.esiApplicable === null || review.esiApplicable === undefined
                        ? lookups.statutoryDefaults
                          ? `Company default (${lookups.statutoryDefaults.esiApplicable ? "Yes" : "No"})`
                          : "Company default"
                        : review.esiApplicable
                          ? "Yes"
                          : "No"
                    }
                  />
                  <ReviewItem
                    label="TDS applicable"
                    value={
                      review.tdsApplicable === null || review.tdsApplicable === undefined
                        ? lookups.statutoryDefaults
                          ? `Company default (${lookups.statutoryDefaults.tdsApplicable ? "Yes" : "No"})`
                          : "Company default"
                        : review.tdsApplicable
                          ? "Yes"
                          : "No"
                    }
                  />
                  <ReviewItem
                    label="TDS deducted this FY"
                    value={`₹${Number(review.tdsDeductedYtd ?? 0).toLocaleString("en-IN")}`}
                  />
                </ReviewSection>
                <ReviewSection title="Address" stepIndex={2} onEdit={setStep}>
                  <ReviewItem
                    label="Current address"
                    value={
                      currentLines.length > 0 ? (
                        <span className="block space-y-0.5">
                          {currentLines.map((l, i) => (
                            <span key={i} className="block">
                              {l}
                            </span>
                          ))}
                        </span>
                      ) : (
                        "—"
                      )
                    }
                  />
                  <ReviewItem
                    label="Permanent address"
                    value={
                      permanentLines.length > 0 ? (
                        <span className="block space-y-0.5">
                          {permanentLines.map((l, i) => (
                            <span key={i} className="block">
                              {l}
                            </span>
                          ))}
                          {sameAddress && <span className="block text-muted">(Same as current)</span>}
                        </span>
                      ) : (
                        "—"
                      )
                    }
                  />
                </ReviewSection>
                <ReviewSection title="Banking" stepIndex={3} onEdit={setStep}>
                  {addBankLater ||
                  (!review.bankDetails?.accountHolder &&
                    !review.bankDetails?.bankName &&
                    !review.bankDetails?.accountNumber &&
                    !review.bankDetails?.ifsc) ? (
                    <ReviewItem label="Salary bank account" value="Pending (add later from Employee Profile)" />
                  ) : (
                    <>
                      <ReviewItem label="Account holder" value={review.bankDetails?.accountHolder || "—"} />
                      <ReviewItem label="Bank" value={review.bankDetails?.bankName || "—"} />
                      <ReviewItem label="Account number" value={review.bankDetails?.accountNumber || "—"} />
                      <ReviewItem label="IFSC" value={review.bankDetails?.ifsc || "—"} />
                      <ReviewItem label="Branch" value={review.bankDetails?.branch || "—"} />
                    </>
                  )}
                </ReviewSection>
              </div>
            )}

            {/* Footer */}
            <div className="mt-6 flex items-center justify-between border-t border-line pt-4">
              {step > 0 ? (
                <Button type="button" variant="ghost" onClick={() => setStep((s) => s - 1)}>
                  <ChevronLeft className="h-4 w-4" /> Back
                </Button>
              ) : (
                <span />
              )}
              {step < LAST_STEP ? (
                <Button
                  key="wizard-next"
                  type="button"
                  variant="accent"
                  data-wizard-next="true"
                  loading={checkingStep}
                  onClick={() => void goNext()}
                >
                  Continue <ChevronRight className="h-4 w-4" />
                </Button>
              ) : (
                <Button key="wizard-submit" type="submit" variant="accent" loading={submitting} disabled={!reviewReady}>
                  Add employee
                </Button>
              )}
            </div>
          </Card>
        </div>
      </form>

      <Dialog
        open={!!createdLogin}
        onClose={closeLoginDialog}
        title="Login created"
        footer={
          <>
            <Button variant="outline" onClick={copyLogin}>
              {copied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />} Copy
            </Button>
            <Button onClick={closeLoginDialog}>Done</Button>
          </>
        }
      >
        {createdLogin && (
          <div className="space-y-4">
            <p className="text-sm text-muted">
              A login has been created for{" "}
              <span className="font-medium text-ink">{createdLogin.name}</span>.
            </p>
            <div className="space-y-2 rounded-2xl border border-line bg-soft px-4 py-3 font-mono text-sm text-ink">
              <p>
                <span className="text-muted">Email: </span>
                {createdLogin.email}
              </p>
              <p>
                <span className="text-muted">Password: </span>
                {createdLogin.temporaryPassword}
              </p>
            </div>
            <p className="text-sm text-muted">
              Shown only once — share it with the employee so they can sign in on their phone.
            </p>
          </div>
        )}
      </Dialog>
    </div>
  );
}
