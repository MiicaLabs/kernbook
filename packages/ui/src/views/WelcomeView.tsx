import { FilePlus2, FolderOpen, X } from "lucide-react";
import { BrandMonogram } from "../components/BrandMonogram";
import { Button } from "../primitives/button";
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
                    <Button
                      variant="ghost"
                      onClick={() => onOpenRecent(recent.path)}
                      className="h-auto w-full justify-between gap-3 rounded-lg px-3 py-2 text-left font-normal hover:bg-surface-hover"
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
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon-xs"
                      aria-label={`Remove ${recent.name} from recent notebooks`}
                      onClick={() => onRemoveRecent(recent.path)}
                      className="absolute right-2 top-1/2 -translate-y-1/2 text-on-surface-muted opacity-0 hover:bg-transparent hover:text-on-surface group-hover:opacity-100 focus-visible:opacity-100"
                    >
                      <X className="size-3.5" />
                    </Button>
                  </li>
                ))}
              </ul>
            </section>
          )}

          <div className="mt-2 px-4 py-2 rounded-full bg-surface-inset border border-divider text-xs text-on-surface-variant flex items-center gap-2">
            <span>Check your kernels and runtimes anytime.</span>
            <Button variant="link" onClick={onOpenDoctor} className="h-auto p-0 text-xs font-medium">
              Open Doctor →
            </Button>
            {onAutoConfigure && (
              <Button
                variant="outline"
                onClick={onAutoConfigure}
                className="h-auto rounded-full border-divider bg-surface-panel px-2.5 py-0.5 text-xs font-normal text-on-surface hover:border-outline hover:bg-surface-panel"
              >
                Auto-Configure Rust
              </Button>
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
    <Button
      variant="outline"
      onClick={onClick}
      className="h-auto flex-col items-start gap-1.5 whitespace-normal rounded-[14px] border-divider bg-surface-card p-4 text-left font-normal cell-elevation hover:border-outline hover:bg-surface-card"
    >
      <div className="mb-1">{icon}</div>
      <span className="text-[14px] font-medium text-on-surface">{title}</span>
      <span className="text-xs text-on-surface-muted">{subtitle}</span>
    </Button>
  );
}
