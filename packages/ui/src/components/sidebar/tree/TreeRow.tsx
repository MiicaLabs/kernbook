import { ChevronRight, FileText, Folder, FolderOpen } from "lucide-react";
import type { ReactNode } from "react";
import type { WorkspaceTreeNode } from "../../../ports";
import { useI18n } from "../../../i18n";
import { cn } from "../../../lib/utils";
import { NameInput } from "./NameInput";

/** One entry of the tree: the focusable tree item (or its rename input), a drag source and drop target, then its menu. */
export function TreeRow({
  node,
  depth,
  isOpen,
  selected,
  highlighted,
  tabbable,
  renaming,
  dropInto,
  menu,
  renameProblem,
  canDrop,
  onDragStart,
  onDragEnd,
  onDragOverTarget,
  onDropAt,
  onFocus,
  onActivate,
  onCancelRename,
  onCommitRename,
}: {
  node: WorkspaceTreeNode;
  depth: number;
  isOpen: boolean;
  selected: boolean;
  /** Ringed as the current drop target. */
  highlighted: boolean;
  tabbable: boolean;
  renaming: boolean;
  /** The folder a drop on this row lands in: the folder itself, or the folder holding the file. */
  dropInto: string;
  menu: ReactNode;
  renameProblem: (name: string) => string | null;
  canDrop: (target: string) => boolean;
  onDragStart: () => void;
  onDragEnd: () => void;
  onDragOverTarget: (target: string) => void;
  onDropAt: (target: string) => void;
  onFocus: () => void;
  onActivate: () => void;
  onCancelRename: () => void;
  onCommitRename: (name: string) => void;
}) {
  const { t } = useI18n();
  const isDir = node.kind === "dir";
  return (
    <div
      role="none"
      className={cn(
        "group/row flex items-center rounded-md pr-1 hover:bg-surface-hover has-[[role=treeitem]:focus-visible]:ring-2 has-[[role=treeitem]:focus-visible]:ring-inset has-[[role=treeitem]:focus-visible]:ring-primary/60",
        selected && "bg-primary-container text-on-primary-container hover:bg-primary-container",
        highlighted && "ring-2 ring-primary ring-inset",
      )}
    >
      <div
        role="treeitem"
        data-path={node.path}
        data-testid={isDir ? "tree-dir" : "tree-file"}
        aria-level={depth + 1}
        aria-expanded={isDir ? isOpen : undefined}
        aria-selected={selected}
        tabIndex={tabbable ? 0 : -1}
        draggable={!renaming}
        onDragStart={(e) => {
          onDragStart();
          e.dataTransfer.effectAllowed = "move";
          e.dataTransfer.setData("text/plain", node.path);
        }}
        onDragEnd={onDragEnd}
        onDragOver={(e) => {
          if (!canDrop(dropInto)) return;
          e.preventDefault();
          e.stopPropagation();
          onDragOverTarget(dropInto);
        }}
        onDrop={(e) => {
          e.preventDefault();
          e.stopPropagation();
          onDropAt(dropInto);
        }}
        onFocus={onFocus}
        onContextMenu={(e) => {
          // The app's own menu replaces the WebView's, which offers Reload and Inspect.
          e.preventDefault();
          e.currentTarget.parentElement?.querySelector<HTMLElement>("[data-menu-trigger]")?.click();
        }}
        onClick={onActivate}
        title={node.path}
        className="flex min-w-0 flex-1 cursor-pointer items-center gap-1.5 rounded-md py-1 type-body outline-none"
        style={{ paddingLeft: 8 + depth * 14 }}
      >
        {renaming ? (
          <NameInput
            initial={node.name}
            label={t("tree.rename", { name: node.name })}
            testId={isDir ? "tree-rename-input" : "notebook-rename-input"}
            problem={renameProblem}
            onCancel={onCancelRename}
            onCommit={onCommitRename}
          />
        ) : (
          <>
            <ChevronRight aria-hidden className={cn("size-3.5 shrink-0 transition-transform", !isDir && "invisible", isOpen && "rotate-90")} />
            {isDir ? (
              isOpen ? <FolderOpen aria-hidden className="size-3.5 shrink-0" /> : <Folder aria-hidden className="size-3.5 shrink-0" />
            ) : (
              <FileText aria-hidden className="size-3.5 shrink-0" />
            )}
            <span className="min-w-0 flex-1 truncate">{node.name}</span>
          </>
        )}
      </div>
      {menu}
    </div>
  );
}
