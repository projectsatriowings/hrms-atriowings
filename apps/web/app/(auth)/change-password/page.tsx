"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { AlertCircle } from "lucide-react";
import { useAuth } from "@/context/AuthContext";
import { apiPost, ApiError } from "@/lib/api";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Input } from "@/components/ui/Input";
import { LogoMark } from "@/components/brand/Logo";

/**
 * Forced password-change step: reached via AuthContext.login() when the
 * login response carries mustChangePassword (temporary/auto-created
 * passwords, or after an admin reset). The API also enforces this: until
 * this form succeeds, the session may only call auth endpoints.
 */
export default function ChangePasswordPage() {
  const { user, refreshUser } = useAuth();
  const router = useRouter();
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const onSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (newPassword.length < 8) {
      setError("New password must be at least 8 characters.");
      return;
    }
    if (newPassword !== confirm) {
      setError("New passwords do not match.");
      return;
    }
    setSubmitting(true);
    try {
      await apiPost("/auth/change-password", { currentPassword, newPassword });
      await refreshUser();
      router.push("/dashboard");
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Password change failed. Please try again.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="crextio-canvas relative flex min-h-screen items-center justify-center overflow-hidden px-4 py-10">
      <div className="animate-rise relative z-10 w-full max-w-md">
        <div className="mb-6 flex flex-col items-center text-center">
          <div className="inline-flex h-14 w-14 items-center justify-center rounded-3xl border border-line bg-surface shadow-bento">
            <LogoMark className="h-8 w-8" />
          </div>
        </div>

        <Card className="p-6 sm:p-8">
          <h1 className="text-2xl font-normal tracking-tight text-ink">Change your password</h1>
          <p className="mt-1.5 text-sm text-muted">
            {user ? `Signed in as ${user.email}. ` : ""}You are using a temporary password — set a new one to continue.
          </p>
          <form onSubmit={onSubmit} className="mt-5 space-y-5">
            {error && (
              <div className="flex items-start gap-2.5 rounded-2xl border border-danger/30 bg-danger-soft px-3.5 py-3 text-sm text-danger">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                <span>{error}</span>
              </div>
            )}
            <div className="space-y-1.5">
              <label htmlFor="current-password" className="block text-sm font-medium text-inksoft">
                Current (temporary) password <span className="text-danger">*</span>
              </label>
              <Input
                id="current-password"
                type="password"
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                autoComplete="current-password"
                required
              />
            </div>
            <div className="space-y-1.5">
              <label htmlFor="new-password" className="block text-sm font-medium text-inksoft">
                New password (min 8 characters) <span className="text-danger">*</span>
              </label>
              <Input
                id="new-password"
                type="password"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                autoComplete="new-password"
                required
              />
            </div>
            <div className="space-y-1.5">
              <label htmlFor="confirm-password" className="block text-sm font-medium text-inksoft">
                Confirm new password <span className="text-danger">*</span>
              </label>
              <Input
                id="confirm-password"
                type="password"
                value={confirm}
                onChange={(e) => setConfirm(e.target.value)}
                autoComplete="new-password"
                required
              />
            </div>
            <Button className="w-full" size="lg" loading={submitting} type="submit">
              Change password and continue
            </Button>
          </form>
        </Card>
      </div>
    </div>
  );
}
