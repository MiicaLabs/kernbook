import { ResizeHandle } from "../components/ResizeHandle";
import { SidebarStart } from "../components/SidebarStart";
import { FavoritesList } from "../components/sidebar/FavoritesList";
import { SidebarHeader } from "../components/sidebar/SidebarHeader";
import { WorkspaceTreePanel } from "../components/sidebar/WorkspaceTreePanel";
import { useI18n } from "../i18n";
import { layoutStore, MIN_SIDEBAR } from "../lib/layout-store";
import type { NotebookDocument, RecentWorkspace, WorkspaceFile } from "../ports";
import { basename, type ActiveRoute } from "./notebook-helpers";
import { NotebookRow } from "./NotebookRow";
import { SidebarNav } from "./SidebarNav";
import type { FolderActions } from "./use-folder-actions";
import type { WorkspaceConfig } from "./use-workspace-config";

/** The left column: the start actions with no folder, else the open notebook and the folder tree; then the tool pages. */
export function AppSidebar({
  view,
  width,
  maxWidth,
  onResize,
  emptyShell,
  workspaces,
  workspaceDir,
  config,
  files,
  doc,
  dirty,
  favorites,
  folder,
  onNavigate,
  onNewNotebook,
  onOpenFile,
  onOpenDialog,
  onCloseNotebook,
  onToggleFavorite,
  onPathChanged,
}: {
  view: ActiveRoute;
  width: number;
  maxWidth: number;
  onResize: (width: number) => void;
  emptyShell: boolean;
  workspaces: RecentWorkspace[];
  workspaceDir: string | undefined;
  config: WorkspaceConfig;
  files: WorkspaceFile[];
  doc: NotebookDocument | null;
  dirty: boolean;
  favorites: string[];
  folder: FolderActions;
  onNavigate: (route: ActiveRoute) => void;
  onNewNotebook: () => void;
  onOpenFile: (path: string) => void;
  onOpenDialog: () => void;
  onCloseNotebook: () => void;
  onToggleFavorite: (path: string) => void;
  onPathChanged: (from: string, to: string) => void;
}) {
  const { t } = useI18n();
  const { manifest } = config;
  return (
    <>
      <aside
        data-testid="sidebar-left"
        style={{ width }}
        className="shrink-0 bg-surface-panel border-r border-divider flex flex-col justify-between select-none"
      >
        {emptyShell && (
          <SidebarStart
            workspaces={workspaces}
            onOpenWorkspace={(path) => void folder.openWorkspace(path)}
            onOpenFolder={() => void folder.openFolder()}
            onNewNotebook={onNewNotebook}
          />
        )}
        {!emptyShell && (
          <div className="p-3 flex flex-col gap-4 min-h-0 overflow-y-auto">
            <SidebarHeader
              workspaceName={workspaceDir ? config.workspaceName : undefined}
              onNewNotebook={() => void folder.newNotebookHere()}
              onOpenFolder={() => void folder.openFolder()}
              onOpenFile={() => void onOpenDialog()}
            />

            <FavoritesList
              paths={favorites}
              activePath={view === "notebook" ? (doc?.path ?? null) : null}
              onOpen={(path) => void onOpenFile(path)}
            />

            <nav aria-label={t("app.workspaceFiles")} className="flex flex-col gap-1">
              {/* The open notebook, a draft and a file outside the folder included, keeps its own titled row while it is open. */}
              {doc && (
                <>
                  <h2 className="px-2.5 pb-1 type-overline text-on-surface-muted">{t("sidebar.openNotebook")}</h2>
                  <NotebookRow
                    name={basename(doc.path) || t("app.untitled")}
                    active={view === "notebook"}
                    open
                    unsaved={dirty || !doc.path}
                    onOpen={() => onNavigate("notebook")}
                    onClose={onCloseNotebook}
                  />
                </>
              )}
              {workspaceDir && (
                // Remounted when the list of notebooks changes, so the app's own saves show up too.
                <WorkspaceTreePanel
                  key={files.map((f) => f.path).join("|")}
                  ignorePaths={config.ignorePaths}
                  label={manifest?.workspace.name ?? undefined}
                  description={manifest?.workspace.description}
                  root={workspaceDir}
                  selectedPath={doc?.path ?? null}
                  onOpen={(path) => void onOpenFile(path)}
                  createRequest={folder.treeRequest}
                  favorites={favorites}
                  onToggleFavorite={onToggleFavorite}
                  onRenameRoot={(name) => void config.renameWorkspace(name)}
                  onCreateRequestHandled={() => folder.setTreeRequest(null)}
                  onPathChanged={onPathChanged}
                />
              )}
            </nav>
          </div>
        )}

        <SidebarNav view={view} onNavigate={onNavigate} />
      </aside>
      <ResizeHandle
        side="left"
        label={t("app.resizeSidebar")}
        width={width}
        min={MIN_SIDEBAR}
        max={maxWidth}
        onResize={onResize}
        onReset={() => layoutStore.reset("left")}
      />
    </>
  );
}
