import { cn } from "@/lib/cn";

function initials(name: string): string {
  return name
    .split(" ")
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]!.toUpperCase())
    .join("");
}

const SIZES = {
  sm: "h-8 w-8 text-xs",
  md: "h-10 w-10 text-sm",
  lg: "h-14 w-14 text-lg",
};

export function Avatar({
  name,
  size = "md",
  tone = "warm",
  className,
}: {
  name: string;
  size?: keyof typeof SIZES;
  tone?: "warm" | "charcoal";
  className?: string;
}) {
  return (
    <div
      className={cn(
        "flex shrink-0 items-center justify-center rounded-full font-semibold ring-1 ring-inset",
        tone === "charcoal"
          ? "bg-charcoal text-white ring-charcoal/20"
          : "bg-accent-soft text-accent-ink ring-accent/30",
        SIZES[size],
        className,
      )}
      aria-label={name}
    >
      {initials(name)}
    </div>
  );
}
