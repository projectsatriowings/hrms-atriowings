"use client";

import { forwardRef, useState, type InputHTMLAttributes } from "react";
import { Eye, EyeOff } from "lucide-react";
import { cn } from "@/lib/cn";

export const Input = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement>>(function Input(
  { className, type, ...rest },
  ref,
) {
  const [showPassword, setShowPassword] = useState(false);
  const isPassword = type === "password";

  const input = (
    <input
      ref={ref}
      type={isPassword ? (showPassword ? "text" : "password") : type}
      className={cn(
        "h-10 w-full rounded-2xl border border-line bg-surface px-3.5 text-sm text-ink transition-colors",
        "placeholder:text-faint",
        "focus:border-ink focus:outline-none focus:ring-2 focus:ring-accent/40",
        "disabled:cursor-not-allowed disabled:bg-soft disabled:text-muted",
        isPassword && "pr-10",
        className,
      )}
      {...rest}
    />
  );

  if (!isPassword) return input;

  return (
    <div className="relative">
      {input}
      <button
        type="button"
        onClick={() => setShowPassword((v) => !v)}
        aria-label={showPassword ? "Hide password" : "Show password"}
        aria-pressed={showPassword}
        className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-full p-1.5 text-faint transition-colors hover:bg-soft hover:text-inksoft focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ink"
      >
        {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
      </button>
    </div>
  );
});
