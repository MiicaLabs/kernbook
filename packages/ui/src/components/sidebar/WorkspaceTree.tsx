import type { WorkspaceEntryKind, WorkspaceTreeNode } from "../../ports";
import { useI18n } from "../../i18n";
import { cn } from "../../lib/utils";
import { ConfirmDialog } from "../ConfirmDialog";
import { CreateRow } from "./tree/CreateRow";
import { TreeRootHeader } from "./tree/TreeRootHeader";
import { TreeRow } from "./tree/TreeRow";
import { TreeRowMenu } from "./tree/TreeRowMenu";
import { useTreeInteraction } from "./tree/use-tree-interaction";

export { validName } from "./tree/tree-helpers";

type Done = unknown;

export interface WorkspaceTreeProps {
  /** Absolute path of the workspace root: the key the open folders are saved under, and the root drop target. */
  root: string;
  /** Heading of the tree, such as the manifest's workspace name; the folder name when absent. */
  label?: string;
  /** Shown as the heading's tooltip, such as the manifest's description. */
  description?: string | null;
  tree: WorkspaceTreeNode[];
  selectedPath: string | null;
  onOpen: (path: string) => void;
  onCreate: (parent: string, name: string, kind: WorkspaceEntryKind) => Done;
  onRename: (path: string, newName: string, kind: "dir" | "file") => Done;
  onMove: (path: string, newParent: string) => Done;
  onDelete: (path: string) => Done;
  /** Renames the workspace's display name (the heading); the folder itself stays where it is. Without it the heading menu has no Rename. */
  onRenameRoot?: (name: string) => Done;
  /** Opens the inline name input for a new notebook or folder, inside the selected folder or at the root. */
  createRequest?: { kind: WorkspaceEntryKind; id: number } | null;
  /** Called once a `createRequest` has been taken, so a remount does not replay it. */
  onCreateRequestHandled?: () => void;
  /** Starred notebook paths, and the toggle behind the file menu's favorite entry. */
  favorites?: readonly string[];
  onToggleFavorite?: (path: string) => void;
}

/** The collapsible folder and notebook tree of the open workspace. Controlled: the parent owns the data and performs the actions. */
export function WorkspaceTree({
  root,
  label,
  description,
  tree,
  selectedPath,
  onOpen,
  onCreate,
  onRename,
  onMove,
  onDelete,
  onRenameRoot,
  createRequest,
  onCreateRequestHandled,
  favorites = [],
  onToggleFavorite,
}: WorkspaceTreeProps) {
  const { t } = useI18n();
  const s = useTreeInteraction({ root, label, tree, selectedPath, onOpen, onMove, createRequest, onCreateRequestHandled });
  const { creating, pendingDelete, rootName } = s;

  const createRow = (depth: number) =>
    creating && (
      <CreateRow
        depth={depth}
        kind={creating.kind}
        problem={s.nameProblem(creating.parent, creating.kind)}
        onCancel={() => s.setCreating(null)}
        onCommit={(name) => {
          const { parent, kind } = creating;
          s.setCreating(null);
          void onCreate(parent, name, kind);
        }}
      />
    );

  return (
    <div className="flex min-h-0 flex-1 flex-col" data-testid="workspace-tree-panel">
      <TreeRootHeader
        root={root}
        rootName={rootName}
        description={description}
        renaming={s.renamingRoot}
        onStartRename={onRenameRoot && (() => s.setRenamingRoot(true))}
        onCancelRename={() => s.setRenamingRoot(false)}
        onCommitRename={(name) => {
          s.setRenamingRoot(false);
          if (name !== rootName) void onRenameRoot?.(name);
        }}
        onNew={(kind) => s.startCreate(kind, root)}
      />

      <div
        ref={s.container}
        role="tree"
        aria-label={t("tree.ariaLabel")}
        data-testid="workspace-tree"
        onKeyDown={s.onKeyDown}
        onDragOver={(e) => {
          if (s.canDrop(root)) {
            e.preventDefault();
            s.setDropTarget(root);
          }
        }}
        onDrop={(e) => {
          e.preventDefault();
          s.drop(root);
        }}
        className={cn("min-h-0 flex-1 overflow-y-auto px-1 pb-2", s.dropTarget === root && "bg-surface-hover")}
      >
        {s.rows.map(({ node, depth, parent }) => {
          const isDir = node.kind === "dir";
          const here = isDir ? node.path : parent;
          return (
            <div key={node.path}>
              <TreeRow
                node={node}
                depth={depth}
                isOpen={isDir && s.open.has(node.path)}
                selected={selectedPath === node.path}
                highlighted={s.dropTarget === node.path}
                tabbable={s.tabStop === node.path}
                renaming={s.renaming === node.path}
                dropInto={here}
                renameProblem={s.nameProblem(parent, isDir ? "folder" : "notebook", node)}
                canDrop={s.canDrop}
                onDragStart={() => s.dragStart(node.path)}
                onDragEnd={s.dragEnd}
                onDragOverTarget={s.setDropTarget}
                onDropAt={s.drop}
                onFocus={() => s.setActive(node.path)}
                onActivate={() => {
                  s.setActive(node.path);
                  if (isDir) s.toggle(node.path);
                  else onOpen(node.path);
                }}
                onCancelRename={() => s.setRenaming(null)}
                onCommitRename={(name) => {
                  s.setRenaming(null);
                  if (name !== node.name) void onRename(node.path, name, node.kind);
                }}
                menu={
                  <TreeRowMenu
                    node={node}
                    favorite={favorites.includes(node.path)}
                    moveTargets={s.moveTargets(node)}
                    onNew={(kind) => s.startCreate(kind, here)}
                    onToggleFavorite={onToggleFavorite && (() => onToggleFavorite(node.path))}
                    onRename={() => s.startRename(node.path)}
                    onMove={(folder) => void onMove(node.path, folder)}
                    onDelete={() => s.setPendingDelete(node)}
                  />
                }
              />
              {creating?.parent === node.path && createRow(depth + 1)}
            </div>
          );
        })}
        {creating?.parent === root && createRow(0)}
        {s.rows.length === 0 && !creating && <p className="px-3 py-2 type-label text-on-surface-muted">{t("tree.empty")}</p>}
      </div>

      <ConfirmDialog
        open={pendingDelete !== null}
        title={pendingDelete?.kind === "dir" ? t("tree.deleteFolderTitle") : t("tree.deleteNotebookTitle")}
        description={
          pendingDelete?.kind === "dir"
            ? t("tree.deleteFolderBody", { name: pendingDelete.name })
            : t("tree.deleteNotebookBody", { name: pendingDelete?.name ?? "" })
        }
        confirmLabel={t("tree.delete")}
        confirmTestId="tree-delete-confirm"
        onCancel={() => s.setPendingDelete(null)}
        onConfirm={() => {
          const target = pendingDelete;
          s.setPendingDelete(null);
          if (target) void onDelete(target.path);
        }}
      />
    </div>
  );
}
