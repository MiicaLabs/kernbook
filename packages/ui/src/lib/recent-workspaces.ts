import type { RecentNotebook } from "../ports";

export interface RecentWorkspace {
  /** The folder, with the home directory shown as `~`. */
  dir: string;
  name: string;
  last_opened_at: number;
  /** The notebook opened last in this folder; opening it opens the folder too. */
  latestPath: string;
  paths: string[];
}

// shortcut: the host lists recent notebooks only, so a workspace is a folder that holds one; add a recent-workspaces store for folders opened without a notebook.
/** Groups recent notebooks (latest first) by folder, keeping the order of each folder's latest notebook. */
export function recentWorkspaces(recents: RecentNotebook[]): RecentWorkspace[] {
  const byDir = new Map<string, RecentWorkspace>();
  for (const r of recents) {
    const found = byDir.get(r.dir);
    if (found) found.paths.push(r.path);
    else
      byDir.set(r.dir, {
        dir: r.dir,
        name: r.dir.split("/").filter(Boolean).pop() ?? r.dir,
        last_opened_at: r.last_opened_at,
        latestPath: r.path,
        paths: [r.path],
      });
  }
  return [...byDir.values()];
}
