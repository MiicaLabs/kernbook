import type { WorkspaceEntryKind, WorkspaceTreeNode } from "../../../ports";

/** One visible line of the tree: an entry, its nesting depth and the folder it sits in. */
export interface Row {
  node: WorkspaceTreeNode;
  depth: number;
  parent: string;
}

/** A folder as a move target, with the depth the menu indents it by. */
export interface FolderRow {
  name: string;
  path: string;
  depth: number;
}

export const dirname = (path: string) => path.slice(0, Math.max(path.lastIndexOf("/"), 0)) || "/";
export const inside = (path: string, folder: string) => path === folder || path.startsWith(`${folder}/`);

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
export const finalName = (name: string, kind: WorkspaceEntryKind, renamed?: WorkspaceTreeNode) => {
  const n = name.trim();
  if (renamed) {
    const ext = renamed.kind === "file" && !extension(n) && extension(renamed.name);
    return ext ? `${n}.${ext}` : n;
  }
  return kind === "notebook" && !n.endsWith(".md") ? `${n}.md` : n;
};

/** The entries directly inside `folder`. */
export const childrenOf = (tree: WorkspaceTreeNode[], folder: string, root: string): WorkspaceTreeNode[] => {
  if (folder === root) return tree;
  for (const node of tree) {
    if (node.kind !== "dir") continue;
    if (node.path === folder) return node.children;
    if (inside(folder, node.path)) return childrenOf(node.children, folder, root);
  }
  return [];
};

/** The visible rows in tree order: a folder's children follow it only while it is open. */
export function flatten(nodes: WorkspaceTreeNode[], open: ReadonlySet<string>, parent: string, depth = 0): Row[] {
  return nodes.flatMap((node) => [
    { node, depth, parent },
    ...(node.kind === "dir" && open.has(node.path) ? flatten(node.children, open, node.path, depth + 1) : []),
  ]);
}

/** Every folder in tree order with its depth, so a menu can draw the same hierarchy as the sidebar. */
export function folderRows(nodes: WorkspaceTreeNode[], depth = 1): FolderRow[] {
  return nodes.flatMap((n) => (n.kind === "dir" ? [{ name: n.name, path: n.path, depth }, ...folderRows(n.children, depth + 1)] : []));
}
