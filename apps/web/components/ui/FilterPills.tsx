"use client";

import type { KeyboardEvent } from "react";
import { cn } from "@/lib/cn";

export interface PillOption {
  value: string;
  label: string;
  count?: number;
}

export function FilterPills({
  options,
  value,
  onChange,
  className,
}: {
  options: PillOption[];
  value: string;
  onChange: (value: string) => void;
  className?: string;
}) {
  const onKeyDown = (e: KeyboardEvent<HTMLButtonElement>, idx: number) => {
    if (options.length === 0) return;
    let next = -1;
    if (e.key === "ArrowRight") next = (idx + 1) % options.length;
    else if (e.key === "ArrowLeft") next = (idx - 1 + options.length) % options.length;
    else if (e.key === "Home") next = 0;
    else if (e.key === "End") next = options.length - 1;
    if (next === -1) return;
    e.preventDefault();
    const btns = e.currentTarget.parentElement?.querySelectorAll<HTMLButtonElement>("button");
    btns?.[next]?.focus();
    onChange(options[next]!.value);
  };

  return (
    <div className={cn("flex flex-wrap gap-2", className)}>
      {options.map((o, idx) => {
        const active = o.value === value;
        return (
          <button
            key={o.value}
            type="button"
            aria-pressed={active}
            onClick={() => onChange(o.value)}
            onKeyDown={(e) => onKeyDown(e, idx)}
            className={cn(
              "inline-flex h-9 items-center gap-1.5 rounded-full border px-4 text-sm font-medium transition-colors",
              active
                ? "border-charcoal bg-charcoal text-white shadow-sm"
                : "border-line bg-surface text-muted hover:bg-soft hover:text-ink",
            )}
          >
            {o.label}
            {o.count !== undefined && (
              <span
                className={cn(
                  "rounded-full px-1.5 py-0.5 text-xs tabular-nums",
                  active ? "bg-white/15 text-white" : "bg-soft text-muted",
                )}
              >
                {o.count}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}
