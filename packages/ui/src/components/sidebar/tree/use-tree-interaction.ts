import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import type { WorkspaceEntryKind, WorkspaceTreeNode } from "../../../ports";
import { useI18n } from "../../../i18n";
import { workspaceTreeStore, useExpandedPaths } from "../../../stores/workspaceTreeStore";
import { childrenOf, dirname, finalName, flatten, folderRows, inside, validName } from "./tree-helpers";

type Done = unknown;

export interface TreeInteractionOptions {
  root: string;
  label?: string;
  tree: WorkspaceTreeNode[];
  selectedPath: string | null;
  onOpen: (path: string) => void;
  onMove: (path: string, newParent: string) => Done;
  createRequest?: { kind: WorkspaceEntryKind; id: number } | null;
  onCreateRequestHandled?: () => void;
}

/** What the tree is doing: expansion, focus, inline rename and create, drag and drop, delete confirmation and the keyboard. */
export function useTreeInteraction({
  root,
  label,
  tree,
  selectedPath,
  onOpen,
  onMove,
  createRequest,
  onCreateRequestHandled,
}: TreeInteractionOptions) {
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

  const startRename = (path: string) => {
    setCreating(null);
    setRenaming(path);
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
  const dragStart = (path: string) => {
    dragged.current = path;
  };
  const dragEnd = () => {
    dragged.current = null;
    setDropTarget(null);
  };

  const openMenu = (path: string) => rowEl(path)?.parentElement?.querySelector<HTMLElement>("[data-menu-trigger]")?.click();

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
        startRename(node.path);
        break;
      case "Delete":
        setPendingDelete(node);
        break;
      case "ContextMenu":
        openMenu(node.path);
        break;
      default:
        if (!(e.key === "F10" && e.shiftKey)) return;
        openMenu(node.path);
    }
    e.preventDefault();
  };

  return {
    open,
    rows,
    rootName,
    tabStop,
    container,
    nameProblem,
    active,
    setActive,
    renaming,
    setRenaming,
    startRename,
    renamingRoot,
    setRenamingRoot,
    creating,
    setCreating,
    startCreate,
    pendingDelete,
    setPendingDelete,
    dropTarget,
    setDropTarget,
    canDrop,
    drop,
    dragStart,
    dragEnd,
    toggle,
    moveTargets,
    onKeyDown,
  };
}
