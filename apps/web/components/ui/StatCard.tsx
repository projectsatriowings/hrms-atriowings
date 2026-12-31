"use client";

import Link from "next/link";
import { ArrowUpRight, type LucideIcon } from "lucide-react";
import { Card } from "./Card";
import { cn } from "@/lib/cn";
import { useCountUp } from "@/lib/useCountUp";

/** Counts integer stats smoothly; formats fractional numbers without rounding away decimals. */
function CountUpValue({ value }: { value: number }) {
  const current = useCountUp(value);
  return <>{new Intl.NumberFormat("en-IN", { maximumFractionDigits: 2 }).format(current)}</>;
}

export function StatCard({
  label,
  value,
  sub,
  href,
  icon: Icon,
  variant = "default",
  actionLabel,
  className,
}: {
  label: string;
  value: React.ReactNode;
  sub?: React.ReactNode;
  href?: string;
  icon?: LucideIcon;
  variant?: "default" | "charcoal" | "accent" | "solid-blue";
  actionLabel?: string;
  className?: string;
}) {
  const isCharcoal = variant === "charcoal";
  const isSolidBlue = variant === "solid-blue";
  const isDark = isCharcoal || isSolidBlue;
  const isAccent = variant === "accent";

  const cardVariant = isSolidBlue ? "solid-blue" : isCharcoal ? "charcoal" : isAccent ? "warm" : "default";

  const inner = (
    <Card
      variant={cardVariant}
      className={cn(
        "group relative p-5 transition-all duration-300 ease-out",
        href && "hover:-translate-y-1 hover:shadow-lg",
        isAccent && "border-accent/40 bg-accent-soft",
        className,
      )}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p
            className={cn(
              "text-xs font-medium tracking-wide",
              isDark ? "text-white/80" : isAccent ? "text-accent-ink" : "text-muted",
            )}
          >
            {label}
          </p>
          <p
            className={cn(
              "mt-2 text-3xl font-light tabular-nums tracking-tight",
              isDark ? "text-white" : "text-ink",
            )}
          >
            {typeof value === "number" ? <CountUpValue value={value} /> : value}
          </p>
          {sub && (
            <div
              className={cn(
                "mt-2 text-xs",
                isDark ? "text-white/75" : isAccent ? "text-accent-ink/90" : "text-muted",
              )}
            >
              {sub}
            </div>
          )}
        </div>

        <div className="flex items-center gap-2">
          {href ? (
            <span
              aria-hidden
              title={actionLabel ?? `Open ${label}`}
              className={cn(
                "inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full transition-all duration-200 group-hover:scale-110",
                isDark
                  ? "bg-white/15 text-white group-hover:bg-white group-hover:text-ink"
                  : "border border-line bg-soft/80 text-inksoft group-hover:border-accent group-hover:bg-accent group-hover:text-white",
              )}
            >
              <ArrowUpRight className="h-4 w-4" />
            </span>
          ) : Icon ? (
            <div
              className={cn(
                "flex h-9 w-9 shrink-0 items-center justify-center rounded-full transition-transform duration-200 group-hover:scale-110",
                isDark
                  ? "bg-white/15 text-white"
                  : isAccent
                    ? "bg-accent text-white"
                    : "bg-soft text-inksoft",
              )}
            >
              <Icon className="h-4 w-4" />
            </div>
          ) : null}
        </div>
      </div>
    </Card>
  );

  return href ? (
    <Link href={href} aria-label={actionLabel ?? label} className="block rounded-3xl">
      {inner}
    </Link>
  ) : (
    inner
  );
}
