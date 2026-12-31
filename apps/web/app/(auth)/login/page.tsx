"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { AlertCircle } from "lucide-react";
import { loginSchema, type LoginInput } from "@hrms/shared";
import { useAuth } from "@/context/AuthContext";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Input } from "@/components/ui/Input";
import { FormField } from "@/components/ui/FormField";
import { LogoMark } from "@/components/brand/Logo";
import { ApiError } from "@/lib/api";

export default function LoginPage() {
  const { user, loading, login } = useAuth();
  const router = useRouter();
  const [serverError, setServerError] = useState<string | null>(null);

  const {
    register,
    handleSubmit,
    setValue,
    formState: { errors, isSubmitting },
  } = useForm<LoginInput>({ resolver: zodResolver(loginSchema) });

  const DEMO_ACCOUNTS = [
    { role: "MD", email: "admin@atriowings.in" },
    { role: "HR", email: "hr@atriowings.in" },
    { role: "Employee", email: "thalha@gmail.com" },
  ] as const;

  const fillDemo = (email: string) => {
    setServerError(null);
    setValue("email", email, { shouldValidate: true });
    setValue("password", "Admin@1234", { shouldValidate: true });
  };

  useEffect(() => {
    if (!loading && user) router.replace("/dashboard");
  }, [loading, user, router]);

  const onSubmit = async (data: LoginInput) => {
    setServerError(null);
    try {
      await login(data.email, data.password);
      router.push("/dashboard");
    } catch (e) {
      setServerError(
        e instanceof ApiError
          ? e.status === 401
            ? "Invalid email or password. Please try again."
            : e.message
          : "Sign-in failed. Please try again.",
      );
    }
  };

  return (
    <div className="crextio-canvas relative flex min-h-screen items-center justify-center overflow-hidden px-4 py-10">
      <div
        aria-hidden
        className="animate-drift no-print pointer-events-none absolute -right-24 -top-24 h-80 w-80 rounded-full bg-accent/20 blur-3xl"
      />
      <div
        aria-hidden
        className="animate-drift-slow no-print pointer-events-none absolute -bottom-32 -left-24 h-80 w-80 rounded-full bg-accent-2/15 blur-3xl"
      />

      <div className="animate-rise relative z-10 w-full max-w-md">
        <div className="mb-7 flex flex-col items-center text-center">
          <div className="inline-flex h-16 w-16 items-center justify-center rounded-3xl border border-line bg-surface shadow-bento">
            <LogoMark className="h-9 w-9" />
          </div>
          <h1 className="mt-4 text-3xl font-normal tracking-tight text-ink">Attenza</h1>
          <p className="mt-1 text-sm text-muted">HR without the follow-up</p>
        </div>

        <Card className="p-6 sm:p-8">
          <div className="mb-5 flex items-center justify-between gap-2">
            <p className="text-sm font-semibold text-ink">Sign in to your workspace</p>
            <span className="rounded-full bg-accent-soft px-2.5 py-0.5 text-[11px] font-medium text-accent-ink">
              Workspace
            </span>
          </div>

          <form onSubmit={handleSubmit(onSubmit)} className="space-y-5" noValidate>
            {serverError && (
              <div className="flex items-start gap-2.5 rounded-2xl border border-danger/30 bg-danger-soft px-3.5 py-3 text-sm text-danger">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                <span>{serverError}</span>
              </div>
            )}
            <FormField label="Work email" error={errors.email?.message} required>
              <Input
                type="email"
                autoComplete="email"
                placeholder="you@company.in"
                {...register("email")}
              />
            </FormField>
            <FormField label="Password" error={errors.password?.message} required>
              <Input
                type="password"
                autoComplete="current-password"
                placeholder="••••••••"
                {...register("password")}
              />
            </FormField>
            <Button type="submit" loading={isSubmitting} className="w-full" size="lg">
              Sign in
            </Button>
            <p className="text-center text-sm">
              <Link
                href="/forgot-password"
                className="font-medium text-ink underline-offset-4 hover:underline"
              >
                Forgot password?
              </Link>
            </p>
          </form>

          <div className="mt-6 border-t border-line pt-5">
            <p className="mb-3 text-center text-xs font-medium text-muted">
              Demo credentials (password: <span className="font-mono text-inksoft">Admin@1234</span>)
            </p>
            <div className="grid grid-cols-3 gap-2">
              {DEMO_ACCOUNTS.map((acc) => (
                <button
                  key={acc.email}
                  type="button"
                  onClick={() => fillDemo(acc.email)}
                  className="rounded-2xl border border-line bg-canvas-warm px-3 py-2.5 text-left transition-all duration-150 hover:border-charcoal/40 hover:bg-accent-soft/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ink"
                >
                  <span className="block text-xs font-semibold text-ink">{acc.role}</span>
                  <span className="block truncate text-[11px] text-muted">{acc.email}</span>
                </button>
              ))}
            </div>
          </div>
        </Card>

        <p className="mt-6 text-center text-xs text-muted">
          Protected workspace. Contact HR for access.
        </p>
      </div>
    </div>
  );
}
