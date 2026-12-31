import Link from "next/link";
import { ArrowLeft } from "lucide-react";

export function PageHeader({
  title,
  description,
  action,
  backHref,
  kpiStrip,
}: {
  title: string;
  description?: string;
  action?: React.ReactNode;
  backHref?: string;
  kpiStrip?: React.ReactNode;
}) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
      <div className="min-w-0">
        {backHref && (
          <Link
            href={backHref}
            className="mb-2.5 inline-flex items-center gap-1.5 rounded-full border border-line bg-surface px-3 py-1 text-xs font-medium text-muted shadow-pill transition-colors duration-150 hover:bg-soft hover:text-ink"
          >
            <ArrowLeft className="h-3.5 w-3.5" /> Back
          </Link>
        )}
        <h1 className="text-3xl font-normal tracking-tight text-ink sm:text-[34px] sm:leading-tight">
          {title}
        </h1>
        {description && <p className="mt-1.5 text-sm text-muted">{description}</p>}
      </div>
      {(kpiStrip || action) && (
        <div className="flex flex-wrap items-center gap-3">
          {kpiStrip}
          {action && <div className="flex shrink-0 flex-wrap items-center gap-2">{action}</div>}
        </div>
      )}
    </div>
  );
}
