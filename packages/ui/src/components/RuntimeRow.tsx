import type { ReactNode } from "react";
import { Cpu, type LucideIcon } from "lucide-react";
import { cn } from "../lib/utils";
import type { CellLanguage } from "./CodeCell";
import { LanguageGlyph } from "./LanguageGlyph";

const GLYPH: Record<string, CellLanguage> = {
  rust: "rust",
  python: "python",
  sql: "sql",
  typescript: "ts",
  ts: "ts",
  javascript: "js",
  js: "js",
  go: "go",
};

/** A runtime's logo in a small tile; a chip icon for a language without one. */
export function RuntimeGlyph({ language, icon: Icon = Cpu }: { language?: string | null; icon?: LucideIcon }) {
  const glyph = GLYPH[language ?? ""];
  return (
    <span aria-hidden className="flex size-10 shrink-0 items-center justify-center rounded-xl border border-divider bg-surface-inset text-on-surface-variant">
      {glyph ? <LanguageGlyph language={glyph} size={20} /> : <Icon className="size-5" />}
    </span>
  );
}

export type Tone = "running" | "ok" | "idle" | "warning" | "error";

const TONE: Record<Tone, { chip: string; dot: string }> = {
  running: { chip: "bg-emerald-container text-on-emerald-container", dot: "bg-emerald kernel-breathe" },
  ok: { chip: "bg-emerald-container text-on-emerald-container", dot: "bg-emerald" },
  idle: { chip: "border border-divider bg-surface-inset text-on-surface-variant", dot: "bg-on-surface-muted/60" },
  warning: { chip: "bg-amber-container text-on-amber-container", dot: "bg-amber" },
  error: { chip: "bg-error-container text-on-error-container", dot: "bg-on-error-container" },
};

/** A status as a small pill with a colored dot. */
export function StatusChip({ tone, children, testId }: { tone: Tone; children: ReactNode; testId?: string }) {
  return (
    <span data-testid={testId} className={cn("inline-flex shrink-0 items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-medium", TONE[tone].chip)}>
      <span aria-hidden className={cn("size-1.5 rounded-full", TONE[tone].dot)} />
      {children}
    </span>
  );
}

/** One line of a runtime list: logo, name and status, a muted detail line, and the actions on the right. */
export function RuntimeRow({
  glyph,
  title,
  status,
  detail,
  monoDetail = false,
  actions,
  children,
  testId,
}: {
  glyph: ReactNode;
  title: ReactNode;
  status?: ReactNode;
  detail?: ReactNode;
  monoDetail?: boolean;
  actions?: ReactNode;
  /** Extra content under the row, such as a command to copy. */
  children?: ReactNode;
  testId?: string;
}) {
  return (
    <article data-testid={testId} className="flex flex-col gap-3 px-5 py-4">
      <div className="flex items-center gap-4">
        {glyph}
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-[14px] font-semibold text-on-surface">{title}</h3>
            {status}
          </div>
          {detail && (
            <p className={cn("truncate text-on-surface-muted", monoDetail ? "font-mono text-[11px]" : "text-[13px]")} title={typeof detail === "string" ? detail : undefined}>
              {detail}
            </p>
          )}
        </div>
        {actions && <div className="flex shrink-0 items-center gap-2">{actions}</div>}
      </div>
      {children}
    </article>
  );
}

/** A titled card holding runtime rows separated by lines. */
export function RuntimeList({ title, aside, children, label }: { title: string; aside?: ReactNode; children: ReactNode; label?: string }) {
  return (
    <section aria-label={label ?? title} className="flex flex-col gap-2">
      <div className="flex min-h-6 items-center justify-between gap-3 px-1">
        <h2 className="text-[11px] font-medium tracking-wide text-on-surface-muted uppercase">{title}</h2>
        {aside}
      </div>
      <div className="divide-y divide-divider overflow-hidden rounded-card border border-divider bg-surface-card cell-elevation">{children}</div>
    </section>
  );
}

/** The large title of a tool page, with its icon tile, like the Settings sections. */
export function PageHeader({ icon: Icon, title, subtitle, actions }: { icon: LucideIcon; title: string; subtitle?: ReactNode; actions?: ReactNode }) {
  return (
    <header className="flex flex-wrap items-start justify-between gap-4">
      <div className="flex min-w-0 items-center gap-3">
        <span aria-hidden className="flex size-10 shrink-0 items-center justify-center rounded-2xl border border-divider bg-surface-card text-primary">
          <Icon className="size-5" />
        </span>
        <div className="min-w-0">
          <h1 className="text-[29px] leading-tight font-semibold tracking-[-0.02em] text-on-surface">{title}</h1>
          {subtitle && <p className="text-[13px] text-on-surface-variant">{subtitle}</p>}
        </div>
      </div>
      {actions && <div className="flex shrink-0 items-center gap-2">{actions}</div>}
    </header>
  );
}

/** The outline pill used by the actions of these pages. */
export const PAGE_BUTTON = "h-8 gap-1.5 rounded-full border-divider bg-surface-card px-3.5 text-[12px] hover:bg-surface-hover";
