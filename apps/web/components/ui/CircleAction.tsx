import Link from "next/link";
import { ArrowUpRight } from "lucide-react";
import { cn } from "@/lib/cn";

export function CircleAction({
  href,
  onClick,
  label,
  dark = false,
  size = "md",
  className,
}: {
  href?: string;
  onClick?: () => void;
  label: string;
  dark?: boolean;
  size?: "sm" | "md";
  className?: string;
}) {
  const classes = cn(
    "inline-flex shrink-0 items-center justify-center rounded-full transition-all duration-150",
    size === "sm" ? "h-8 w-8" : "h-10 w-10",
    dark
      ? "bg-white/10 text-white hover:bg-accent hover:text-charcoal"
      : "border border-line bg-soft/80 text-inksoft hover:border-charcoal hover:bg-charcoal hover:text-white",
    className,
  );

  const iconSize = size === "sm" ? "h-3.5 w-3.5" : "h-4 w-4";

  if (href) {
    return (
      <Link href={href} aria-label={label} title={label} className={classes}>
        <ArrowUpRight className={iconSize} />
      </Link>
    );
  }

  return (
    <button type="button" onClick={onClick} aria-label={label} title={label} className={classes}>
      <ArrowUpRight className={iconSize} />
    </button>
  );
}
