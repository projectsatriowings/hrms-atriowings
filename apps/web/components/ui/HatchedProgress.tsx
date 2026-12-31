import { cn } from "@/lib/cn";

export interface HatchedSegment {
  label: string;
  value: number;
  tone: "accent" | "charcoal" | "hatched";
}

const HEIGHTS = {
  sm: "h-2.5",
  md: "h-4",
  lg: "h-7",
};

export function HatchedProgress({
  value,
  max = 100,
  label,
  showPercent = false,
  dark = false,
  height = "md",
  segments,
  className,
}: {
  value: number;
  max?: number;
  label?: string;
  showPercent?: boolean;
  dark?: boolean;
  height?: "sm" | "md" | "lg";
  segments?: HatchedSegment[];
  className?: string;
}) {
  const safeMax = max > 0 ? max : 100;
  const pct = Math.max(0, Math.min(100, Math.round((value / safeMax) * 100)));

  const segTotal = segments
    ? segments.reduce((acc, s) => acc + Math.max(0, s.value), 0) || 1
    : 1;

  return (
    <div className={cn("space-y-1.5", className)}>
      {(label || showPercent) && (
        <div className="flex items-center justify-between gap-2 text-xs">
          {label && (
            <span className={cn("font-medium", dark ? "text-white/80" : "text-muted")}>{label}</span>
          )}
          {showPercent && (
            <span
              className={cn(
                "rounded-full px-2 py-0.5 text-[11px] font-semibold tabular-nums",
                dark ? "bg-white/10 text-accent-2" : "bg-accent-soft text-accent-ink",
              )}
            >
              {pct}%
            </span>
          )}
        </div>
      )}

      <div
        role="progressbar"
        aria-valuenow={pct}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-label={label ?? "Progress"}
        className={cn(
          "flex w-full overflow-hidden rounded-full",
          dark ? "bg-hatched-dark" : "bg-hatched border border-line/70",
          HEIGHTS[height],
        )}
      >
        {segments && segments.length > 0 ? (
          segments.map((seg) => {
            const segPct = Math.max(0, Math.min(100, (seg.value / segTotal) * 100));
            if (segPct <= 0) return null;
            return (
              <div
                key={seg.label}
                title={`${seg.label}: ${seg.value}`}
                style={{ width: `${segPct}%` }}
                className={cn(
                  "h-full transition-all duration-300",
                  seg.tone === "accent" && "bg-accent",
                  seg.tone === "charcoal" && (dark ? "bg-white/25" : "bg-charcoal"),
                  seg.tone === "hatched" && (dark ? "bg-hatched-dark" : "bg-hatched"),
                )}
              />
            );
          })
        ) : (
          <div
            style={{ width: `${pct}%` }}
            className={cn(
              "h-full rounded-full transition-all duration-300",
              dark ? "bg-accent-2" : "bg-accent",
            )}
          />
        )}
      </div>
    </div>
  );
}
