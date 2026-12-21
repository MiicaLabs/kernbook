import { toast } from "sonner";
import { useI18n } from "../../i18n";
import { useTransport } from "../../context/transport-context";
import { isIgnored } from "../../lib/manifest-filter";
import type { WorkspaceTreeNode } from "../../ports";
import { workspaceTreeStore } from "../../stores/workspaceTreeStore";
import { WorkspaceTree } from "./WorkspaceTree";
import { useWorkspaceTree } from "./use-workspace-tree";

/**
 * The workspace tree wired to the transport: loads and live-refreshes the tree, runs the file actions and
 * reports failures as toasts. `onPathChanged` tells the app that an open notebook was renamed or moved,
 * `onDeleted` that a path is gone, and `onOpen` also receives a notebook right after it is created.
 */
export function WorkspaceTreePanel({
  root,
  selectedPath,
  onOpen,
  onPathChanged,
  onDeleted,
  onRenameRoot,
  createRequest,
  onCreateRequestHandled,
  favorites,
  onToggleFavorite,
  ignorePaths = [],
  label,
  description,
}: {
  root: string;
  label?: string;
  description?: string | null;
  selectedPath: string | null;
  onOpen: (path: string) => void;
  onPathChanged?: (from: string, to: string) => void;
  onDeleted?: (path: string) => void;
  onRenameRoot?: (name: string) => void;
  createRequest?: { kind: "notebook" | "folder"; id: number } | null;
  onCreateRequestHandled?: () => void;
  favorites?: readonly string[];
  onToggleFavorite?: (path: string) => void;
  /** Paths of the workspace manifest hidden from the tree, relative to `root`. */
  ignorePaths?: readonly string[];
}) {
  const transport = useTransport();
  const { t, locale } = useI18n();
  const { tree: fullTree, error, reload } = useWorkspaceTree();
  const hide = (nodes: WorkspaceTreeNode[]): WorkspaceTreeNode[] =>
    nodes
      .filter((n) => !isIgnored(root, n.path, ignorePaths))
      .map((n) => (n.kind === "dir" ? { ...n, children: hide(n.children) } : n));
  const tree = ignorePaths.length === 0 ? fullTree : hide(fullTree);

  const attempt = async (action: () => Promise<void>) => {
    try {
      await action();
    } catch (err) {
      toast.error(String(err));
    } finally {
      void reload();
    }
  };

  const relocate = (from: string, to: string) => {
    workspaceTreeStore.rebase(root, from, to);
    onPathChanged?.(from, to);
  };

  return (
    <>
      {error && (
        <p role="alert" className="px-3 py-1 text-[12px] text-on-surface-muted">
          {t("tree.readError", { error })}
        </p>
      )}
      <WorkspaceTree
        root={root}
        label={label}
        description={description}
        tree={tree}
        selectedPath={selectedPath}
        onOpen={onOpen}
        createRequest={createRequest}
        onCreateRequestHandled={onCreateRequestHandled}
        favorites={favorites}
        onToggleFavorite={onToggleFavorite}
        onRenameRoot={onRenameRoot}
        onCreate={(parent, name, kind) =>
          attempt(async () => {
            const path = await transport.createWorkspaceEntry(parent, name, kind, locale);
            if (kind === "notebook") onOpen(path);
          })
        }
        onRename={(path, newName, kind) =>
          attempt(async () =>
            relocate(
              path,
              await (kind === "file"
                ? transport.renameNotebook(path, newName)
                : transport.renameWorkspaceEntry(path, newName)),
            ),
          )
        }
        onMove={(path, newParent) => attempt(async () => relocate(path, await transport.moveWorkspaceEntry(path, newParent)))}
        onDelete={(path) =>
          attempt(async () => {
            await transport.deleteWorkspaceEntry(path);
            onDeleted?.(path);
          })
        }
      />
    </>
  );
}
