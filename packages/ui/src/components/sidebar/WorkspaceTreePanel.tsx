import { toast } from "sonner";
import { useTransport } from "../../context/transport-context";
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
  createRequest,
  onCreateRequestHandled,
}: {
  root: string;
  selectedPath: string | null;
  onOpen: (path: string) => void;
  onPathChanged?: (from: string, to: string) => void;
  onDeleted?: (path: string) => void;
  createRequest?: { kind: "notebook" | "folder"; id: number } | null;
  onCreateRequestHandled?: () => void;
}) {
  const transport = useTransport();
  const { tree, error, reload } = useWorkspaceTree();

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
          Could not read the folder: {error}
        </p>
      )}
      <WorkspaceTree
        root={root}
        tree={tree}
        selectedPath={selectedPath}
        onOpen={onOpen}
        createRequest={createRequest}
        onCreateRequestHandled={onCreateRequestHandled}
        onCreate={(parent, name, kind) =>
          attempt(async () => {
            const path = await transport.createWorkspaceEntry(parent, name, kind);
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
