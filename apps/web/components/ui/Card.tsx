import { cn } from "@/lib/cn";

export type CardVariant = "default" | "charcoal" | "soft" | "warm" | "solid-blue" | "solid-violet";

const VARIANTS: Record<CardVariant, string> = {
  default: "border-line bg-surface shadow-bento",
  charcoal: "dark-surface border-charcoal-soft bg-charcoal text-white shadow-bento",
  soft: "border-line bg-soft",
  warm: "border-accent/25 bg-accent-soft",
  "solid-blue": "border-accent bg-accent text-white shadow-bento",
  "solid-violet": "border-accent-2 bg-accent-2 text-white shadow-bento",
};

export function Card({
  className,
  variant = "default",
  children,
}: {
  className?: string;
  variant?: CardVariant;
  children: React.ReactNode;
}) {
  return (
    <div className={cn("theme-fade rounded-3xl border transition-all duration-300 ease-out", VARIANTS[variant], className)}>
      {children}
    </div>
  );
}
