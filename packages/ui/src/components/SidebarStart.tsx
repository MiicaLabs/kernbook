import { FolderOpen, Plus } from "lucide-react";
import { useI18n } from "../i18n";
import type { RecentWorkspace } from "../ports";
import { Button } from "../primitives/button";

const MAX_RECENT = 5;

/** Fills the sidebar while no folder is open: the two ways to start and the folders last opened. */
export function SidebarStart({
  workspaces,
  onOpenWorkspace,
  onOpenFolder,
  onNewNotebook,
}: {
  workspaces: RecentWorkspace[];
  onOpenWorkspace: (path: string) => void;
  onOpenFolder: () => void;
  onNewNotebook: () => void;
}) {
  const { t } = useI18n();
  return (
    <div className="p-3 flex flex-col gap-4 min-h-0 overflow-y-auto">
      <div className="flex flex-col gap-1.5">
        <Button variant="outline" size="sm" onClick={onOpenFolder} className="justify-start gap-2 border-divider bg-surface-card">
          <FolderOpen className="size-3.5" />
          {t("sidebar.openFolderEllipsis")}
        </Button>
        <Button variant="outline" size="sm" onClick={onNewNotebook} className="justify-start gap-2 border-divider bg-surface-card">
          <Plus className="size-3.5" />
          {t("sidebar.newNotebook")}
        </Button>
      </div>
      {workspaces.length > 0 && (
        <section aria-label={t("sidebar.recentWorkspaces")} className="flex flex-col gap-1">
          <h2 className="px-1 text-[11px] font-medium uppercase tracking-wide text-on-surface-muted">{t("sidebar.recent")}</h2>
          {workspaces.slice(0, MAX_RECENT).map((w) => (
            <Button
              key={w.path}
              variant="ghost"
              size="sm"
              title={w.path}
              onClick={() => onOpenWorkspace(w.path)}
              className="h-auto min-w-0 flex-col items-start gap-0 px-2 py-1.5 text-left font-normal hover:bg-surface-hover"
            >
              <span className="w-full truncate text-[13px] text-on-surface">{w.name}</span>
              <span className="w-full truncate text-[11px] text-on-surface-muted">{w.dir}</span>
            </Button>
          ))}
        </section>
      )}
    </div>
  );
}
