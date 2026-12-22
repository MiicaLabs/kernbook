import type { ManifestReadResult, ManifestWriteResult, WorkspaceManifest } from "../manifest";
import type { Locale } from "../preferences";
import type {
  RecentWorkspace,
  TrustedWorkspaceEntry,
  WorkspaceEntryKind,
  WorkspaceFile,
  WorkspaceTreeNode,
} from "../workspace";

/** The workspace folder: its files and tree, the recent folders, trust and the `.kernbook` manifest. */
export interface WorkspaceTransport {
  listWorkspaceFiles(): Promise<WorkspaceFile[]>;
  /** Calls `cb` after `.md` files in the folder change outside the app. Returns the function that unsubscribes. */
  onWorkspaceFilesChanged(cb: () => void): () => void;
  /** Lets the user pick the folder listed in the sidebar; returns it, or null when cancelled. */
  openFolderDialog(): Promise<string | null>;
  /** Shows the open workspace folder in the system file manager; rejects when no folder is open. */
  openWorkspaceInFinder(): Promise<void>;
  /** Folders opened lately, latest first, with their current trust; folders gone from the disk are left out. */
  listRecentWorkspaces(): Promise<RecentWorkspace[]>;
  /** Reopens a folder from the recent list. The host refuses any other path, and never changes its trust. */
  openWorkspace(path: string): Promise<void>;
  removeRecentWorkspace(path: string): Promise<void>;
  /** The folder where Save opens for a new notebook: the user's choice, else `~/Documents/Kernbook`. */
  getDefaultFolder(): Promise<string>;
  /** Asks for a folder and keeps it as the default, telling whether it is empty; null when the user cancels. */
  chooseDefaultFolder(): Promise<{ path: string; empty: boolean } | null>;

  // Workspace folder tree (every path is confined to the workspace root by the host)
  listWorkspaceTree(): Promise<WorkspaceTreeNode[]>;
  /** Creates a folder, or a notebook (`.md` is added when missing) inside `parent`; returns the new path. */
  createWorkspaceEntry(parent: string, name: string, kind: WorkspaceEntryKind, locale?: Locale): Promise<string>;
  /** Renames the entry in place; returns the new path. */
  renameWorkspaceEntry(path: string, newName: string): Promise<string>;
  /** Moves the entry into the folder `newParent`; returns the new path. */
  moveWorkspaceEntry(path: string, newParent: string): Promise<string>;
  /** Deletes a file or folder; the workspace root itself is refused. */
  deleteWorkspaceEntry(path: string): Promise<void>;
  /** Calls `cb` when the tree changes outside the app (the app's own writes are suppressed). Returns the unsubscribe function. */
  onWorkspaceTreeChanged(cb: () => void): () => void;

  /** Trusts or distrusts the current workspace folder for good; rejects when no folder is open. */
  setWorkspaceTrust(trusted: boolean, confirmBroad?: boolean): Promise<boolean>;
  listTrustedWorkspaces(): Promise<TrustedWorkspaceEntry[]>;
  revokeTrustedWorkspace(path: string): Promise<void>;

  /** The open workspace's `.kernbook`, or null when it has none. */
  readWorkspaceManifest(): Promise<ManifestReadResult | null>;
  writeWorkspaceManifest(manifest: WorkspaceManifest): Promise<ManifestWriteResult>;
}
