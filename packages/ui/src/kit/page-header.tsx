import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";

/** The large title of a tool page, with its icon tile, a subtitle and the page's actions. */
export function PageHeader({ icon: Icon, title, subtitle, actions }: { icon: LucideIcon; title: string; subtitle?: ReactNode; actions?: ReactNode }) {
  return (
    <header className="flex flex-wrap items-start justify-between gap-4">
      <div className="flex min-w-0 items-center gap-3">
        <span aria-hidden className="flex size-10 shrink-0 items-center justify-center rounded-2xl border border-divider bg-surface-card text-primary">
          <Icon className="size-5" />
        </span>
        <div className="min-w-0">
          <h1 className="type-page-title text-on-surface">{title}</h1>
          {subtitle && <p className="type-body text-on-surface-variant">{subtitle}</p>}
        </div>
      </div>
      {actions && <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div>}
    </header>
  );
}
