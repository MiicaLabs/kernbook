import { FilePlus2, FolderOpen, X } from "lucide-react";
import { BrandMonogram } from "../components/BrandMonogram";
import type { RecentNotebook } from "../ports";

const AGO_UNITS: [Intl.RelativeTimeFormatUnit, number][] = [
  ["day", 86400],
  ["hour", 3600],
  ["minute", 60],
];

/** "2 hours ago", "yesterday"; `unixSeconds` is a Unix time. */
function ago(unixSeconds: number): string {
  const diff = unixSeconds - Date.now() / 1000;
  const format = new Intl.RelativeTimeFormat("en", { numeric: "auto" });
  for (const [unit, seconds] of AGO_UNITS) {
    if (Math.abs(diff) >= seconds) return format.format(Math.round(diff / seconds), unit);
  }
  return "just now";
}

export function WelcomeView({
  onNewNotebook,
  onOpenNotebook,
  recents,
  onOpenRecent,
  onRemoveRecent,
  onOpenDoctor,
  onAutoConfigure,
}: {
  onNewNotebook: () => void;
  onOpenNotebook: () => void;
  recents: RecentNotebook[];
  /** Opens the notebook, and its folder as the workspace. */
  onOpenRecent: (path: string) => void;
  onRemoveRecent: (path: string) => void;
  onOpenDoctor: () => void;
  /** Set when Doctor found something Auto-Configure can repair. */
  onAutoConfigure?: () => void;
}) {
  return (
    <div className="h-full overflow-y-auto px-6">
      <div className="min-h-full flex items-center justify-center py-8">
        <div className="w-full max-w-[720px] flex flex-col items-center text-center gap-5">
          <BrandMonogram size={48} />

          <div className="flex flex-col gap-1.5">
            <h1 className="text-[24px] leading-8 font-semibold tracking-[-0.4px] text-on-surface">
              Start thinking in code.
            </h1>
            <p className="text-[14px] text-on-surface-variant">
              Plain Markdown notebooks on your Mac. Run Rust and Python, with more languages to come.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 w-full mt-2">
            <StarterCard
              icon={<FilePlus2 className="w-5 h-5 text-primary" />}
              title="New Notebook"
              subtitle="Rust or Python cells • Plain .md"
              onClick={onNewNotebook}
            />
            <StarterCard
              icon={<FolderOpen className="w-5 h-5 text-on-surface-variant" />}
              title="Open Notebook"
              subtitle="Plain .md files"
              onClick={onOpenNotebook}
            />
          </div>

          {recents.length > 0 && (
            <section aria-label="Recent notebooks" className="w-full text-left flex flex-col gap-1">
              <h2 className="px-3 text-[11px] font-medium uppercase tracking-wide text-on-surface-muted">
                Recent Notebooks
              </h2>
              <ul className="flex flex-col">
                {recents.map((recent) => (
                  <li key={recent.path} className="group relative">
                    <button
                      type="button"
                      onClick={() => onOpenRecent(recent.path)}
                      className="w-full flex items-center justify-between gap-3 rounded-lg px-3 py-2 text-left hover:bg-surface-hover transition-colors cursor-pointer"
                    >
                      <span className="min-w-0 flex flex-col">
                        <span className="truncate text-[13px] font-medium text-on-surface">
                          {recent.name}
                        </span>
                        <span className="truncate font-mono text-[11px] text-on-surface-muted">
                          {recent.dir}
                        </span>
                      </span>
                      <span className="shrink-0 text-[11px] text-on-surface-muted group-hover:invisible group-focus-within:invisible">
                        {ago(recent.last_opened_at)}
                      </span>
                    </button>
                    <button
                      type="button"
                      aria-label={`Remove ${recent.name} from recent notebooks`}
                      onClick={() => onRemoveRecent(recent.path)}
                      className="absolute right-2 top-1/2 -translate-y-1/2 p-1 rounded text-on-surface-muted hover:text-on-surface opacity-0 group-hover:opacity-100 focus-visible:opacity-100 transition-opacity cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          )}

          <div className="mt-2 px-4 py-2 rounded-full bg-surface-inset border border-divider text-xs text-on-surface-variant flex items-center gap-2">
            <span>Check your kernels and runtimes anytime.</span>
            <button
              type="button"
              onClick={onOpenDoctor}
              className="text-primary font-medium hover:underline"
            >
              Open Doctor →
            </button>
            {onAutoConfigure && (
              <button
                type="button"
                onClick={onAutoConfigure}
                className="px-2.5 py-0.5 rounded-full bg-surface-panel border border-divider text-on-surface hover:border-outline"
              >
                Auto-Configure Rust
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

function StarterCard({
  icon,
  title,
  subtitle,
  onClick,
}: {
  icon: React.ReactNode;
  title: string;
  subtitle: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="rounded-[14px] bg-surface-card border border-divider cell-elevation hover:border-outline p-4 flex flex-col items-start text-left gap-1.5 transition-colors cursor-pointer"
    >
      <div className="mb-1">{icon}</div>
      <span className="text-[14px] font-medium text-on-surface">{title}</span>
      <span className="text-xs text-on-surface-muted">{subtitle}</span>
    </button>
  );
}
