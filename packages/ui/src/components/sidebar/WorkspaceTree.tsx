import { ChevronRight, FileText, Folder, FolderOpen, MoreHorizontal } from "lucide-react";
import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from "react";
import type { WorkspaceEntryKind, WorkspaceTreeNode } from "../../ports";
import { Button } from "../../primitives/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "../../primitives/dropdown-menu";
import { Input } from "../../primitives/input";
import { useI18n } from "../../i18n";
import { cn } from "../../lib/utils";
import { workspaceTreeStore, useExpandedPaths } from "../../stores/workspaceTreeStore";
import { ConfirmDialog } from "../ConfirmDialog";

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

interface Row {
  node: WorkspaceTreeNode;
  depth: number;
  parent: string;
}

const dirname = (path: string) => path.slice(0, Math.max(path.lastIndexOf("/"), 0)) || "/";
const inside = (path: string, folder: string) => path === folder || path.startsWith(`${folder}/`);

// Separators, characters Windows refuses (notebooks travel through git) and control characters.
const FORBIDDEN = /[/\\:*?"<>|\u0000-\u001f\u007f]/;
// Most file systems cap a name at 255 bytes; 4 are kept for the `.md` the host may append.
const MAX_NAME_BYTES = 251;

/** A name the host will accept as a single path segment: it also refuses hidden names (a leading dot). */
export const validName = (name: string) => {
  const n = name.trim();
  return n !== "" && !n.startsWith(".") && !FORBIDDEN.test(n) && new TextEncoder().encode(n).length <= MAX_NAME_BYTES;
};

const extension = (name: string) => /.\.([^.]+)$/.exec(name)?.[1];

/**
 * The name the host will write: a new notebook gets `.md` unless it ends with it, and a renamed file keeps
 * its extension when the new name has none.
 */
const finalName = (name: string, kind: WorkspaceEntryKind, renamed?: WorkspaceTreeNode) => {
  const n = name.trim();
  if (renamed) {
    const ext = renamed.kind === "file" && !extension(n) && extension(renamed.name);
    return ext ? `${n}.${ext}` : n;
  }
  return kind === "notebook" && !n.endsWith(".md") ? `${n}.md` : n;
};

/** The entries directly inside `folder`. */
const childrenOf = (tree: WorkspaceTreeNode[], folder: string, root: string): WorkspaceTreeNode[] => {
  if (folder === root) return tree;
  for (const node of tree) {
    if (node.kind !== "dir") continue;
    if (node.path === folder) return node.children;
    if (inside(folder, node.path)) return childrenOf(node.children, folder, root);
  }
  return [];
};

function flatten(nodes: WorkspaceTreeNode[], open: ReadonlySet<string>, parent: string, depth = 0): Row[] {
  return nodes.flatMap((node) => [
    { node, depth, parent },
    ...(node.kind === "dir" && open.has(node.path) ? flatten(node.children, open, node.path, depth + 1) : []),
  ]);
}

interface FolderRow {
  name: string;
  path: string;
  depth: number;
}

/** Every folder in tree order with its depth, so a menu can draw the same hierarchy as the sidebar. */
function folderRows(nodes: WorkspaceTreeNode[], depth = 1): FolderRow[] {
  return nodes.flatMap((n) => (n.kind === "dir" ? [{ name: n.name, path: n.path, depth }, ...folderRows(n.children, depth + 1)] : []));
}

/** A single-line name editor used for rename and create; Enter commits, Escape or blur cancels. */
function NameInput({
  initial,
  label,
  placeholder,
  testId,
  problem,
  onCommit,
  onCancel,
}: {
  initial: string;
  label: string;
  placeholder?: string;
  testId?: string;
  /** Why the typed name cannot be used, or null when it can. */
  problem: (name: string) => string | null;
  onCommit: (name: string) => void;
  onCancel: () => void;
}) {
  const [value, setValue] = useState(initial);
  const ref = useRef<HTMLInputElement>(null);
  const errorId = useId();
  useEffect(() => {
    ref.current?.focus();
    ref.current?.select();
  }, []);
  const error = value.trim() === "" ? null : problem(value);
  return (
    <div className="flex min-w-0 flex-1 flex-col gap-0.5">
      <Input
        ref={ref}
        data-testid={testId}
        aria-label={label}
        placeholder={placeholder}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? errorId : undefined}
        autoComplete="off"
        autoCorrect="off"
        autoCapitalize="off"
        spellCheck={false}
        value={value}
        onChange={(e) => setValue(e.target.value)}
        onBlur={onCancel}
        onKeyDown={(e) => {
          e.stopPropagation();
          if (e.key === "Escape") onCancel();
          if (e.key === "Enter" && value.trim() !== "" && !error) onCommit(value.trim());
        }}
        className="h-6 min-w-0 rounded-md px-1.5 text-[13px] placeholder:text-on-surface-muted"
      />
      {error && (
        <p id={errorId} data-testid="tree-name-error" aria-live="polite" className="px-1.5 text-[11px] leading-snug text-error">
          {error}
        </p>
      )}
    </div>
  );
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
  const expanded = useExpandedPaths(root);
  const open = useMemo(() => new Set(expanded), [expanded]);
  const rows = useMemo(() => flatten(tree, open, root), [tree, open, root]);
  const allFolders = useMemo(() => folderRows(tree), [tree]);

  // `self` is the entry being renamed, which may keep its own name.
  // Compared without case: the default macOS and Windows file systems treat `A.md` and `a.md` as one file.
  const nameProblem = (parent: string, kind: WorkspaceEntryKind, self?: WorkspaceTreeNode) => (name: string) => {
    if (!validName(name)) return t("tree.nameInvalid");
    const wanted = finalName(name, kind, self).toLowerCase();
    const clash = childrenOf(tree, parent, root).find((n) => n.path !== self?.path && n.name.toLowerCase() === wanted);
    return clash ? t("tree.nameTaken", { name: clash.name }) : null;
  };

  const [active, setActive] = useState<string | null>(null);
  const [renaming, setRenaming] = useState<string | null>(null);
  const [renamingRoot, setRenamingRoot] = useState(false);
  const rootName = label || (root.split("/").filter(Boolean).pop() ?? t("tree.files"));
  const [creating, setCreating] = useState<{ parent: string; kind: WorkspaceEntryKind } | null>(null);
  const [pendingDelete, setPendingDelete] = useState<WorkspaceTreeNode | null>(null);
  const [dropTarget, setDropTarget] = useState<string | null>(null);
  const dragged = useRef<string | null>(null);
  const container = useRef<HTMLDivElement>(null);

  // The tab stop is the active row, else the selected one, else the first; a row that vanished falls back the same way.
  const tabStop = [active, selectedPath].find((p) => p && rows.some((r) => r.node.path === p)) ?? rows[0]?.node.path ?? null;
  const rowEl = (path: string) =>
    Array.from(container.current?.querySelectorAll<HTMLElement>("[data-path]") ?? []).find((el) => el.dataset.path === path);
  const focusRow = (path: string) => {
    setActive(path);
    rowEl(path)?.focus();
  };

  const startCreate = (kind: WorkspaceEntryKind, parent?: string) => {
    const here = active ?? selectedPath;
    const current = rows.find((r) => r.node.path === here);
    const target = parent ?? (current ? (current.node.kind === "dir" ? current.node.path : current.parent) : root);
    if (target !== root) workspaceTreeStore.set(root, target, true);
    setRenaming(null);
    setCreating({ parent: target, kind });
  };

  // A request from outside the tree (the sidebar's New notebook) opens the same inline input as the context menu.
  useEffect(() => {
    if (!createRequest) return;
    startCreate(createRequest.kind);
    onCreateRequestHandled?.();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only a new request should start a create
  }, [createRequest]);

  const toggle = (path: string) => workspaceTreeStore.toggle(root, path);

  // The whole folder tree, root first. The current folder and the entry's own subtree stay in place but cannot be chosen.
  const moveTargets = (node: WorkspaceTreeNode) =>
    [{ name: rootName, path: root, depth: 0 }, ...allFolders].map((f) => ({
      ...f,
      disabled: f.path === dirname(node.path) || inside(f.path, node.path),
    }));

  const canDrop = (target: string) => {
    const from = dragged.current;
    return !!from && target !== dirname(from) && !inside(target, from);
  };
  const drop = (target: string) => {
    const from = dragged.current;
    const allowed = canDrop(target);
    dragged.current = null;
    setDropTarget(null);
    if (from && allowed) void onMove(from, target);
  };

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const index = rows.findIndex((r) => r.node.path === tabStop);
    const row = rows[index];
    if (!row || renaming || e.altKey || e.ctrlKey || e.metaKey) return;
    const { node } = row;
    const isOpen = node.kind === "dir" && open.has(node.path);
    const go = (i: number) => rows[i] && focusRow(rows[i].node.path);
    switch (e.key) {
      case "ArrowDown":
        go(index + 1);
        break;
      case "ArrowUp":
        go(index - 1);
        break;
      case "Home":
        go(0);
        break;
      case "End":
        go(rows.length - 1);
        break;
      case "ArrowRight":
        if (node.kind === "dir") isOpen ? go(index + 1) : toggle(node.path);
        break;
      case "ArrowLeft":
        if (isOpen) toggle(node.path);
        else if (row.parent !== root) focusRow(row.parent);
        break;
      case "Enter":
        if (node.kind === "dir") toggle(node.path);
        else onOpen(node.path);
        break;
      case "F2":
        setCreating(null);
        setRenaming(node.path);
        break;
      case "Delete":
        setPendingDelete(node);
        break;
      case "ContextMenu":
        rowEl(node.path)?.parentElement?.querySelector<HTMLElement>("[data-menu-trigger]")?.click();
        break;
      default:
        if (!(e.key === "F10" && e.shiftKey)) return;
        rowEl(node.path)?.parentElement?.querySelector<HTMLElement>("[data-menu-trigger]")?.click();
    }
    e.preventDefault();
  };

  const createRow = (depth: number) =>
    creating && (
      <div role="none" className="flex items-center gap-1.5 py-0.5 pr-2" style={{ paddingLeft: 8 + depth * 14 + 18 }}>
        <NameInput
          initial=""
          label={creating.kind === "folder" ? t("tree.newFolderName") : t("tree.newNotebookName")}
          placeholder={creating.kind === "folder" ? t("tree.folderPlaceholder") : t("tree.notebookPlaceholder")}
          testId={creating.kind === "folder" ? "tree-new-folder-input" : "tree-new-notebook-input"}
          problem={nameProblem(creating.parent, creating.kind)}
          onCancel={() => setCreating(null)}
          onCommit={(name) => {
            const { parent, kind } = creating;
            setCreating(null);
            void onCreate(parent, name, kind);
          }}
        />
      </div>
    );

  return (
    <div className="flex min-h-0 flex-1 flex-col" data-testid="workspace-tree-panel">
      <div className="group/root flex items-center gap-1 px-3 pt-3 pb-1.5" title={description ? `${description}\n${root}` : root}>
        {renamingRoot ? (
          <NameInput
            initial={rootName}
            label={t("tree.rename", { name: rootName })}
            testId="tree-root-rename-input"
            problem={() => null}
            onCancel={() => setRenamingRoot(false)}
            onCommit={(name) => {
              setRenamingRoot(false);
              if (name !== rootName) void onRenameRoot?.(name);
            }}
          />
        ) : (
          <h2 className="min-w-0 flex-1 truncate text-[11px] font-medium uppercase tracking-wide text-on-surface-muted">
            <span className="sr-only">{t("tree.filesLabel")}</span>
            {rootName}
          </h2>
        )}
        <DropdownMenu>
          <DropdownMenuTrigger
            data-testid="tree-root-menu"
            render={
              <Button
                variant="ghost"
                size="icon-xs"
                aria-label={t("tree.actionsFor", { name: rootName })}
                className="shrink-0 opacity-0 focus-visible:opacity-100 group-hover/root:opacity-100 data-popup-open:opacity-100"
              />
            }
          >
            <MoreHorizontal className="size-3.5" />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-48">
            <DropdownMenuItem data-testid="tree-root-menu-new-notebook" onClick={() => startCreate("notebook", root)}>
              {t("tree.newNotebook")}
            </DropdownMenuItem>
            <DropdownMenuItem data-testid="tree-root-menu-new-folder" onClick={() => startCreate("folder", root)}>
              {t("tree.newFolder")}
            </DropdownMenuItem>
            {onRenameRoot && (
              <>
                <DropdownMenuSeparator />
                <DropdownMenuItem data-testid="tree-root-menu-rename" onClick={() => setRenamingRoot(true)}>
                  {t("tree.renameAction")}
                </DropdownMenuItem>
              </>
            )}
          </DropdownMenuContent>
        </DropdownMenu>
      </div>

      <div
        ref={container}
        role="tree"
        aria-label={t("tree.ariaLabel")}
        data-testid="workspace-tree"
        onKeyDown={onKeyDown}
        onDragOver={(e) => {
          if (canDrop(root)) {
            e.preventDefault();
            setDropTarget(root);
          }
        }}
        onDrop={(e) => {
          e.preventDefault();
          drop(root);
        }}
        className={cn("min-h-0 flex-1 overflow-y-auto px-1 pb-2", dropTarget === root && "bg-surface-hover")}
      >
        {rows.map(({ node, depth, parent }) => {
          const isDir = node.kind === "dir";
          const isOpen = isDir && open.has(node.path);
          const selected = selectedPath === node.path;
          return (
            <div key={node.path}>
              <div
                role="none"
                className={cn(
                  "group/row flex items-center rounded-md pr-1 hover:bg-surface-hover has-[[role=treeitem]:focus-visible]:ring-2 has-[[role=treeitem]:focus-visible]:ring-inset has-[[role=treeitem]:focus-visible]:ring-primary/60",
                  selected && "bg-primary-container text-on-primary-container hover:bg-primary-container",
                  dropTarget === node.path && "ring-2 ring-primary ring-inset",
                )}
              >
                <div
                  role="treeitem"
                  data-path={node.path}
                  data-testid={isDir ? "tree-dir" : "tree-file"}
                  aria-level={depth + 1}
                  aria-expanded={isDir ? isOpen : undefined}
                  aria-selected={selected}
                  tabIndex={tabStop === node.path ? 0 : -1}
                  draggable={renaming !== node.path}
                  onDragStart={(e) => {
                    dragged.current = node.path;
                    e.dataTransfer.effectAllowed = "move";
                    e.dataTransfer.setData("text/plain", node.path);
                  }}
                  onDragEnd={() => {
                    dragged.current = null;
                    setDropTarget(null);
                  }}
                  onDragOver={(e) => {
                    const target = isDir ? node.path : parent;
                    if (!canDrop(target)) return;
                    e.preventDefault();
                    e.stopPropagation();
                    setDropTarget(target);
                  }}
                  onDrop={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    drop(isDir ? node.path : parent);
                  }}
                  onFocus={() => setActive(node.path)}
                  onContextMenu={(e) => {
                    // The app's own menu replaces the WebView's, which offers Reload and Inspect.
                    e.preventDefault();
                    e.currentTarget.parentElement?.querySelector<HTMLElement>("[data-menu-trigger]")?.click();
                  }}
                  onClick={() => {
                    setActive(node.path);
                    if (isDir) toggle(node.path);
                    else onOpen(node.path);
                  }}
                  title={node.path}
                  className="flex min-w-0 flex-1 cursor-pointer items-center gap-1.5 rounded-md py-1 text-[13px] outline-none"
                  style={{ paddingLeft: 8 + depth * 14 }}
                >
                  {renaming === node.path ? (
                    <NameInput
                      initial={node.name}
                      label={t("tree.rename", { name: node.name })}
                      testId={isDir ? "tree-rename-input" : "notebook-rename-input"}
                      problem={nameProblem(parent, isDir ? "folder" : "notebook", node)}
                      onCancel={() => setRenaming(null)}
                      onCommit={(name) => {
                        setRenaming(null);
                        if (name !== node.name) void onRename(node.path, name, node.kind);
                      }}
                    />
                  ) : (
                    <>
                      <ChevronRight
                        aria-hidden
                        className={cn("size-3.5 shrink-0 transition-transform", !isDir && "invisible", isOpen && "rotate-90")}
                      />
                      {isDir ? (
                        isOpen ? <FolderOpen aria-hidden className="size-3.5 shrink-0" /> : <Folder aria-hidden className="size-3.5 shrink-0" />
                      ) : (
                        <FileText aria-hidden className="size-3.5 shrink-0" />
                      )}
                      <span className="min-w-0 flex-1 truncate">{node.name}</span>
                    </>
                  )}
                </div>

                <DropdownMenu>
                  <DropdownMenuTrigger
                    data-menu-trigger
                    render={
                      <Button
                        variant="ghost"
                        size="icon-xs"
                        tabIndex={-1}
                        aria-label={t("tree.actionsFor", { name: node.name })}
                        className="shrink-0 opacity-0 focus-visible:opacity-100 group-hover/row:opacity-100 data-popup-open:opacity-100"
                      />
                    }
                  >
                    <MoreHorizontal className="size-3.5" />
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end" className="w-48">
                    <DropdownMenuItem data-testid="tree-menu-new-notebook" onClick={() => startCreate("notebook", isDir ? node.path : parent)}>
                      {t("tree.newNotebook")}
                    </DropdownMenuItem>
                    <DropdownMenuItem data-testid="tree-menu-new-folder" onClick={() => startCreate("folder", isDir ? node.path : parent)}>
                      {t("tree.newFolder")}
                    </DropdownMenuItem>
                    <DropdownMenuSeparator />
                    {!isDir && onToggleFavorite && (
                      <DropdownMenuItem data-testid="tree-menu-favorite" onClick={() => onToggleFavorite(node.path)}>
                        {favorites.includes(node.path) ? t("tree.unfavorite") : t("tree.favorite")}
                      </DropdownMenuItem>
                    )}
                    <DropdownMenuItem
                      data-testid={isDir ? "tree-menu-rename" : "notebook-rename-trigger"}
                      onClick={() => {
                        setCreating(null);
                        setRenaming(node.path);
                      }}
                    >
                      {t("tree.renameAction")}
                    </DropdownMenuItem>
                    <DropdownMenuSub>
                      <DropdownMenuSubTrigger data-testid="tree-menu-move">{t("tree.moveTo")}</DropdownMenuSubTrigger>
                      <DropdownMenuSubContent className="max-h-64 w-52">
                        {moveTargets(node).map((f) => (
                          <DropdownMenuItem
                            key={f.path}
                            disabled={f.disabled}
                            onClick={() => void onMove(node.path, f.path)}
                            style={{ paddingLeft: 8 + f.depth * 14 }}
                          >
                            <Folder aria-hidden className="size-3.5 shrink-0" />
                            <span className="truncate">{f.name}</span>
                          </DropdownMenuItem>
                        ))}
                        {moveTargets(node).every((f) => f.disabled) && <DropdownMenuItem disabled>{t("tree.noOtherFolder")}</DropdownMenuItem>}
                      </DropdownMenuSubContent>
                    </DropdownMenuSub>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem data-testid="tree-menu-delete" variant="destructive" onClick={() => setPendingDelete(node)}>
                      {t("tree.delete")}
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              </div>
              {creating?.parent === node.path && createRow(depth + 1)}
            </div>
          );
        })}
        {creating?.parent === root && createRow(0)}
        {rows.length === 0 && !creating && (
          <p className="px-3 py-2 text-[12px] text-on-surface-muted">{t("tree.empty")}</p>
        )}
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
        onCancel={() => setPendingDelete(null)}
        onConfirm={() => {
          const target = pendingDelete;
          setPendingDelete(null);
          if (target) void onDelete(target.path);
        }}
      />
    </div>
  );
}
