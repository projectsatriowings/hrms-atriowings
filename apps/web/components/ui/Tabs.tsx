"use client";

import type { KeyboardEvent } from "react";
import { cn } from "@/lib/cn";

export interface TabDef {
  id: string;
  label: string;
  count?: number;
}

export function Tabs({
  tabs,
  value,
  onChange,
  className,
}: {
  tabs: TabDef[];
  value: string;
  onChange: (id: string) => void;
  className?: string;
}) {
  const onKeyDown = (e: KeyboardEvent<HTMLButtonElement>, idx: number) => {
    if (tabs.length === 0) return;
    let next = -1;
    if (e.key === "ArrowRight") next = (idx + 1) % tabs.length;
    else if (e.key === "ArrowLeft") next = (idx - 1 + tabs.length) % tabs.length;
    else if (e.key === "Home") next = 0;
    else if (e.key === "End") next = tabs.length - 1;
    if (next === -1) return;
    e.preventDefault();
    const list = e.currentTarget.closest('[role="tablist"]');
    const btns = list?.querySelectorAll<HTMLButtonElement>('[role="tab"]');
    btns?.[next]?.focus();
    onChange(tabs[next]!.id);
  };

  return (
    <div
      className={cn(
        "inline-flex max-w-full items-center gap-1 overflow-x-auto rounded-full border border-line bg-soft/80 p-1",
        className,
      )}
      role="tablist"
    >
      {tabs.map((t, idx) => {
        const active = t.id === value;
        return (
          <button
            key={t.id}
            type="button"
            role="tab"
            aria-selected={active}
            tabIndex={active ? 0 : -1}
            onClick={() => onChange(t.id)}
            onKeyDown={(e) => onKeyDown(e, idx)}
            className={cn(
              "inline-flex items-center whitespace-nowrap rounded-full px-4 py-1.5 text-sm font-medium transition-all duration-150",
              active
                ? "bg-charcoal text-white shadow-sm"
                : "text-muted hover:bg-surface/70 hover:text-ink",
            )}
          >
            {t.label}
            {t.count !== undefined && (
              <span
                className={cn(
                  "ml-1.5 rounded-full px-1.5 py-0.5 text-xs tabular-nums",
                  active ? "bg-white/15 text-white" : "bg-surface text-muted",
                )}
              >
                {t.count}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}
