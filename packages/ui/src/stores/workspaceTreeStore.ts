import { useSyncExternalStore } from "react";

export const TREE_KEY = "kernbook-tree-expanded";

type Saved = Record<string, string[]>;

function read(): Saved {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(TREE_KEY) ?? "null");
    if (!saved || typeof saved !== "object") return {};
    return Object.fromEntries(
      Object.entries(saved).map(([root, paths]) => [
        root,
        Array.isArray(paths) ? paths.filter((p): p is string => typeof p === "string") : [],
      ]),
    );
  } catch {
    return {};
  }
}

const NONE: readonly string[] = [];

/** The folders left open in each workspace, kept per workspace root so they survive restarts. */
export function createWorkspaceTreeStore() {
  let saved = read();
  const listeners = new Set<() => void>();
  const update = (next: Saved) => {
    saved = next;
    try {
      localStorage.setItem(TREE_KEY, JSON.stringify(saved));
    } catch {
      // Storage may be full or blocked; the state still lives in memory for this session.
    }
    listeners.forEach((listener) => listener());
  };
  return {
    expanded: (root: string): readonly string[] => saved[root] ?? NONE,
    set(root: string, path: string, open: boolean) {
      const current = saved[root] ?? [];
      if (current.includes(path) === open) return;
      update({ ...saved, [root]: open ? [...current, path] : current.filter((p) => p !== path) });
    },
    toggle(root: string, path: string) {
      this.set(root, path, !(saved[root] ?? []).includes(path));
    },
    /** Rewrites the open folders after `from` is renamed or moved to `to`, so they stay open. */
    rebase(root: string, from: string, to: string) {
      const current = saved[root];
      if (!current?.some((p) => p === from || p.startsWith(`${from}/`))) return;
      update({ ...saved, [root]: current.map((p) => (p === from || p.startsWith(`${from}/`) ? to + p.slice(from.length) : p)) });
    },
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
  };
}

export const workspaceTreeStore = createWorkspaceTreeStore();

export const useExpandedPaths = (root: string) =>
  useSyncExternalStore(workspaceTreeStore.subscribe, () => workspaceTreeStore.expanded(root));
