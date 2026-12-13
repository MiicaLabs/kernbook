import { ChevronRight, FilePlus2, FileText, FolderOpen, FileUp, TriangleAlert, X } from "lucide-react";
import type { ReactNode } from "react";
import { BrandMonogram } from "../components/BrandMonogram";
import { Badge } from "../primitives/badge";
import { Button } from "../primitives/button";
import { Kbd } from "../primitives/kbd";
import type { RecentWorkspace } from "../ports";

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

/** Home: shown when no notebook is open. */
export function WelcomeView({
  workspaces,
  onOpenWorkspace,
  onRemoveWorkspace,
  onOpenFolder,
  onNewNotebook,
  onOpenNotebook,
  onOpenStarter,
  starterExists,
  needsAttention,
  onOpenDoctor,
  shortcuts,
}: {
  workspaces: RecentWorkspace[];
  onOpenWorkspace: (path: string) => void;
  onRemoveWorkspace: (path: string) => void;
  onOpenFolder: () => void;
  onNewNotebook: () => void;
  onOpenNotebook: () => void;
  onOpenStarter: () => void;
  /** `welcome.md` is already in the default folder; undefined until the host has answered. */
  starterExists?: boolean;
  /** Doctor reported a failing check. */
  needsAttention: boolean;
  onOpenDoctor: () => void;
  shortcuts: { palette: string; newNotebook: string; openNotebook: string };
}) {
  return (
    <div className="h-full overflow-y-auto px-6">
      <div className="mx-auto flex min-h-full w-full max-w-[920px] flex-col justify-center gap-8 py-10">
        <header className="flex flex-col gap-2">
          <BrandMonogram size={32} />
          <h1 className="mt-2 text-[26px] leading-8 font-semibold tracking-[-0.4px] text-on-surface">
            Pick up where you left off
          </h1>
          <p className="text-[14px] text-on-surface-variant">Open a recent workspace or start something new.</p>
        </header>

        <div className="grid grid-cols-1 gap-8 lg:grid-cols-[minmax(0,1fr)_300px] lg:gap-10">
          <section aria-label="Recent workspaces" className="flex min-w-0 flex-col gap-2">
            <div className="flex items-center justify-between px-1">
              <h2 className="text-[11px] font-medium uppercase tracking-wide text-on-surface-muted">
                Recent workspaces
              </h2>
              <Button variant="ghost" size="sm" onClick={onOpenFolder} className="text-on-surface-variant">
                Open Folder…
              </Button>
            </div>
            {workspaces.length > 0 ? (
              <ul className="flex flex-col rounded-[14px] border border-divider bg-surface-card p-1.5">
                {workspaces.map((w) => (
                  <li key={w.path} className="group relative">
                    <Button
                      variant="ghost"
                      onClick={() => onOpenWorkspace(w.path)}
                      className="h-auto w-full justify-start gap-3 rounded-[10px] px-3 py-2.5 text-left font-normal transition-colors duration-120 ease-out hover:bg-surface-hover"
                    >
                      <span className="flex size-9 shrink-0 items-center justify-center rounded-[9px] border border-divider bg-surface-inset text-on-surface-variant transition-colors duration-120 ease-out group-hover:text-primary">
                        <FolderOpen className="size-[18px]" />
                      </span>
                      <span className="min-w-0 flex-1 flex flex-col">
                        <span className="truncate text-[14px] font-medium text-on-surface">{w.name}</span>
                        <span className="truncate font-mono text-xs text-on-surface-muted">{w.dir}</span>
                      </span>
                      <Badge variant="outline" className={w.trusted ? "text-emerald" : "text-on-surface-variant"}>
                        {w.trusted ? "Trusted" : "Restricted"}
                      </Badge>
                      <span className="shrink-0 text-xs text-on-surface-muted group-hover:invisible group-focus-within:invisible">
                        {ago(w.last_opened_at)}
                      </span>
                      <ChevronRight className="size-4 shrink-0 text-on-surface-muted transition-transform duration-120 ease-out group-hover:translate-x-0.5 group-hover:text-on-surface" />
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon-xs"
                      aria-label={`Remove ${w.name} from recent workspaces`}
                      onClick={() => onRemoveWorkspace(w.path)}
                      className="absolute right-9 top-1/2 -translate-y-1/2 text-on-surface-muted opacity-0 hover:bg-transparent hover:text-on-surface group-hover:opacity-100 focus-visible:opacity-100"
                    >
                      <X className="size-3.5" />
                    </Button>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="rounded-[14px] border border-dashed border-divider px-4 py-6 text-center text-xs text-on-surface-muted">
                Workspaces you open will show up here.
              </p>
            )}
          </section>

          <aside className="flex flex-col gap-4">
            <section aria-label="Quick actions" className="flex flex-col gap-2">
              <h2 className="flex min-h-7 items-center px-1 text-[11px] font-medium uppercase tracking-wide text-on-surface-muted">
                Quick actions
              </h2>
              <div className="flex flex-col rounded-[14px] border border-divider bg-surface-card p-1.5">
                <ActionRow icon={<FilePlus2 />} label="New Notebook" onClick={onNewNotebook}>
                  <Kbd>{shortcuts.newNotebook}</Kbd>
                </ActionRow>
                <ActionRow icon={<FileUp />} label="Open Notebook…" onClick={onOpenNotebook}>
                  <Kbd>{shortcuts.openNotebook}</Kbd>
                </ActionRow>
                <ActionRow icon={<FileText />} label={starterExists === undefined ? "Starter Notebook" : starterExists ? "Open Starter Notebook" : "Create Starter Notebook"} onClick={onOpenStarter}>
                  <span className="font-mono text-xs text-on-surface-muted">welcome.md</span>
                </ActionRow>
              </div>
            </section>

            {needsAttention && (
              <div
                role="status"
                className="notice-reveal flex flex-col gap-3 rounded-[14px] border border-amber/35 bg-amber-container p-4"
              >
                <p className="flex items-center gap-2 text-[13px] font-semibold text-on-amber-container">
                  <TriangleAlert className="size-4 shrink-0" />
                  Part of your environment needs attention
                </p>
                <p className="text-xs text-on-amber-container/90">
                  Some languages may not run until it is fixed. You can keep working in the meantime.
                </p>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={onOpenDoctor}
                  className="self-end border-divider bg-surface-panel text-on-surface hover:bg-surface-panel hover:border-outline"
                >
                  Check Environment
                </Button>
              </div>
            )}

            <p className="flex items-center gap-2 px-1 text-xs text-on-surface-muted">
              <Kbd>{shortcuts.palette}</Kbd> opens the command palette
            </p>
          </aside>
        </div>
      </div>
    </div>
  );
}

function ActionRow({
  icon,
  label,
  onClick,
  children,
}: {
  icon: ReactNode;
  label: string;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <Button
      variant="ghost"
      onClick={onClick}
      className="h-auto w-full justify-start gap-3 rounded-[10px] px-2.5 py-2.5 text-left font-normal transition-colors duration-120 ease-out hover:bg-surface-hover"
    >
      <span className="flex size-[30px] shrink-0 items-center justify-center rounded-lg border border-divider bg-surface-inset text-primary [&_svg]:size-4">
        {icon}
      </span>
      <span className="flex-1 text-[13px] font-medium text-on-surface">{label}</span>
      {children}
    </Button>
  );
}
