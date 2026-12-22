/** A node of the workspace folder tree. Paths are absolute and inside the workspace root. */
export type WorkspaceTreeNode =
  | { kind: "dir"; name: string; path: string; children: WorkspaceTreeNode[] }
  | { kind: "file"; name: string; path: string; file_kind: "md" | "ipynb" };

export type WorkspaceEntryKind = "folder" | "notebook";

/** A folder in the recent list. */
export interface RecentWorkspace {
  /** The canonical path; `openWorkspace` accepts it back. */
  path: string;
  name: string;
  /** The folder, with the home directory shown as `~`. */
  dir: string;
  /** Unix time in seconds. */
  last_opened_at: number;
  trusted: boolean;
}

export interface WorkspaceFile {
  name: string;
  path: string;
  kind: "md" | "ipynb";
}

export interface CacheStats {
  output_cache_path: string;
  output_cache_bytes: number;
  runtime_caches: { label: string; path: string; bytes: number }[];
}

export interface TrustedWorkspaceEntry {
  path: string;
  trusted_at: string | null;
}
