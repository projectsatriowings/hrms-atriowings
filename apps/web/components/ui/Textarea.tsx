"use client";

import { forwardRef, type TextareaHTMLAttributes } from "react";
import { cn } from "@/lib/cn";

export const Textarea = forwardRef<HTMLTextAreaElement, TextareaHTMLAttributes<HTMLTextAreaElement>>(
  function Textarea({ className, ...rest }, ref) {
    return (
      <textarea
        ref={ref}
        className={cn(
          "min-h-[96px] w-full rounded-2xl border border-line bg-surface px-3.5 py-2.5 text-sm text-ink transition-colors",
          "placeholder:text-faint",
          "focus:border-ink focus:outline-none focus:ring-2 focus:ring-accent/40",
          "disabled:cursor-not-allowed disabled:bg-soft disabled:text-muted",
          className,
        )}
        {...rest}
      />
    );
  },
);
