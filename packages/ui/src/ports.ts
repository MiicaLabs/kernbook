export type ExecutionEvent =
  | { type: "status"; status: "starting" | "busy" | "idle" }
  | { type: "stream"; stream: "stdout" | "stderr"; text: string }
  | { type: "execute_result"; execution_count: number; data: Record<string, unknown> }
  | { type: "display_data"; data: Record<string, unknown> }
  | { type: "table"; columns: string[]; rows: string[][]; total_rows: number; truncated: boolean }
  /**
   * A rich MIME output the host already validated and capped. `data` is UTF-8 text, or base64 when `encoding` is
   * "base64" (raster images). `application/json` carries `{ "columns": string[], "rows": string[][] }`.
   * Cached or not, the UI still sanitizes it at render time.
   */
  | {
      type: "rich_output";
      mime: RichMime;
      data: string;
      encoding: "utf8" | "base64";
      truncated: boolean;
      /** Size of the payload before truncation; null when nothing was cut. */
      original_bytes: number | null;
    }
  | { type: "error"; ename: string; evalue: string; traceback: string[] }
  | { type: "completed"; duration_ms: number };

export type RichMime =
  | "application/json"
  | "text/html"
  | "image/png"
  | "image/jpeg"
  | "image/webp"
  | "image/svg+xml";

/** A language whose kernel is missing from the machine and that kernbook can set up. */
export type MissingRuntime = "python" | "rust";

/** The language of a cell that can run as a background task; `ts` and `js` share the Deno runtime. */
export type BackgroundLanguage = "rust" | "python" | "ts" | "js" | "go";

/** What `executeCell` and `startKernel` reject with when no kernel of that language is installed. */
export class RuntimeMissingError extends Error {
  language: MissingRuntime;
  constructor(language: MissingRuntime) {
    super(`${language} is not set up`);
    this.language = language;
  }
}

export interface KernelDescriptor {
  name: string;
  display_name: string;
  language: string;
  spec_dir: string;
}

export interface DoctorCheck {
  id: string;
  title: string;
  detail: string;
  badge: string;
  severity: "ok" | "warning" | "error";
  /** The language this check belongs to; Configure for a language runs only the steps of its checks. */
  language?: "python" | "rust" | "typescript" | "go" | null;
  /** Short name of the check to fix first (for example `rustc`); Configure waits for it. */
  requires?: string | null;
  remediation_cmd?: string | null;
  /** Auto-Configure step ids that repair this check, in run order. */
  fix_steps?: string[];
}

export type SetupEvent =
  | { type: "step_started"; step: string }
  | { type: "output"; step: string; stream: "stdout" | "stderr"; text: string }
  /** Bytes of a verified download; only sent while the total size is known. */
  | { type: "progress"; step: string; current_bytes: number; total_bytes: number }
  | { type: "step_finished"; step: string; ok: boolean }
  /** Last event of a run; `ok` is false when a step failed or the run was cancelled. */
  | { type: "done"; ok: boolean; cancelled: boolean };

export type Cell =
  | { kind: "markdown"; id: string; source: string }
  | {
      kind: "code";
      id: string;
      language: string;
      source: string;
      execution_count: number | null;
      /** Pinned cell: "shortcut" runs on the notebook kernel, "background" in an isolated process. Absent/null: not pinned. */
      pin?: PinMode | null;
      /** Locked against edits (the `readonly` fence attribute); it still runs. Absent: editable. */
      readonly?: boolean;
    };

export type PinMode = "shortcut" | "background";

/** A node of the workspace folder tree. Paths are absolute and inside the workspace root. */
export type WorkspaceTreeNode =
  | { kind: "dir"; name: string; path: string; children: WorkspaceTreeNode[] }
  | { kind: "file"; name: string; path: string; file_kind: "md" | "ipynb" };

export type WorkspaceEntryKind = "folder" | "notebook";

/** Identifies a background task: one per pinned Background cell. */
export interface BackgroundTaskRef {
  notebookPath: string;
  cellId: string;
}

export type BackgroundTaskState =
  | { state: "stopped" }
  | { state: "building" }
  | { state: "starting" }
  | { state: "running"; pid: number; ports: number[]; started_at_ms: number }
  | { state: "stopping" }
  | { state: "failed"; message: string };

export type BackgroundTaskEvent =
  | { type: "state_changed"; state: BackgroundTaskState }
  | { type: "log_batch"; lines: { stream: "stdout" | "stderr"; text: string }[] }
  /** A local bind address (127.0.0.1, localhost, 0.0.0.0, [::1]) seen in the task's output. */
  | { type: "port_detected"; port: number }
  | { type: "exited"; code: number | null };

export interface BackgroundTaskInfo extends BackgroundTaskRef {
  language: BackgroundLanguage;
  state: BackgroundTaskState;
}

export interface CrateDependency {
  name: string;
  version: string;
  features: string[];
}

/** The languages a notebook dependency can belong to; `js` and `ts` share the JavaScript packages. */
export type DependencyLanguage = "rust" | "python" | "js" | "ts" | "go";

/** One notebook dependency: a Rust crate, a Python or JavaScript package, or a Go module. */
export interface Dependency {
  language: DependencyLanguage;
  name: string;
  version: string;
  /** Rust only. */
  features?: string[];
  /** Rust only; absent means the crate's default features are on. */
  defaultFeatures?: boolean;
  /** Python only: `requests[socks]`. */
  extras?: string[];
  /** JavaScript only: a custom registry URL. */
  registry?: string | null;
  /** Go only: the module path, which may stand in for `name`. */
  module?: string | null;
}

/** The package manager that installs JavaScript and TypeScript packages. */
export type JsPackageManager = "pnpm" | "npm" | "bun" | "deno";

/** The package worlds the host installs for a notebook. */
export type PackageEcosystem = "python" | "js" | "go" | "rust";

export type InstallState = "idle" | "installing" | "ready" | "error";

/** How one ecosystem's packages stand: idle, installing, ready or failed (with the installer's log). */
export interface EcosystemStatus {
  ecosystem: PackageEcosystem;
  state: InstallState;
  message?: string | null;
  log: string[];
}

export interface DependencySyncResult {
  /** The Rust kernel still holds crates that were removed, so it must restart. */
  restartRequired: boolean;
  statuses: EcosystemStatus[];
}

/** What a save changed, as counts: the interface words it. */
export interface ChangeSummary {
  first: boolean;
  cellsAdded: number;
  cellsRemoved: number;
  cellsEdited: number;
  packages: boolean;
  kernel: boolean;
  other: boolean;
}

export type RevisionSource = "save" | "restore" | "git" | "external";

/** One saved state of a notebook. Revisions live in the app's database, never in the `.md` file. */
export interface Revision {
  id: number;
  notebookPath: string;
  sha: string;
  /** A name the user gave; absent means the change is described from `change`. */
  title: string | null;
  /** The `ChangeSummary` as JSON. */
  change: string;
  source: RevisionSource;
  /** The revision this one grew from: the previous save, or the one a restore went back to. */
  parentId: number | null;
  /** The Git commit that holds exactly this text. */
  gitCommitOid: string | null;
  /** Seconds since the Unix epoch. */
  createdAt: number;
  bytes: number;
}

export interface RevisionDetail {
  revision: Revision;
  /** The notebook's Markdown at that revision. */
  content: string;
}

export interface DependencyStatusEvent {
  notebookPath: string;
  statuses: EcosystemStatus[];
}

export interface NotebookDocument {
  path: string;
  default_kernel: string;
  /** The Rust entries of `dependencies`, kept for background tasks and older documents. */
  crates: CrateDependency[];
  /** Every dependency of the notebook; absent in documents saved before polyglot packages. */
  dependencies?: Dependency[];
  cells: Cell[];
}

/** A cell run restored from the host's cache when a notebook opens. */
export interface CachedCellOutput {
  cell_id: string;
  /** The cell's code changed since this run. */
  stale: boolean;
  execution_count: number | null;
  duration_ms: number;
  status: "ok" | "error";
  events: ExecutionEvent[];
}

/** What opening a notebook returns: the document, plus the cell runs cached for it. */
export interface OpenedNotebook extends NotebookDocument {
  cached_outputs: CachedCellOutput[];
}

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

/** A notebook in the recent list. */
export interface RecentNotebook {
  path: string;
  name: string;
  /** The notebook's folder, with the home directory shown as `~`. */
  dir: string;
  /** Unix time in seconds. */
  last_opened_at: number;
}

/** Where a cell sits, so the host can cache its run. */
export interface CellRef {
  notebookPath: string;
  /** Position of the cell in the notebook. */
  cellIndex: number;
}

export interface WorkspaceFile {
  name: string;
  path: string;
  kind: "md" | "ipynb";
}

export interface RuntimeStatusSummary {
  workspace_dir: string;
  rustc_version: string | null;
  active_kernel: string | null;
  kernel_ready: boolean;
  /** Whether the current workspace folder is trusted; false while no folder is open. */
  trusted: boolean;
  /** The folder is `$HOME` or a shared location (Downloads, /tmp...): trusting it needs a second confirmation. */
  broad_workspace: boolean;
  /** Whether the embedded SQL engine holds a connection (it opens on the first SQL cell). */
  sql_ready: boolean;
}

/** The pre-warmed Rust kernel slot of the host's kernel pool. */
export type WarmSlotState =
  | { state: "cold" }
  | { state: "warming" }
  /** `warmed_at_ms` is unix milliseconds. */
  | { state: "warm"; warmed_at_ms: number }
  | { state: "disabled"; reason: "preference" | "untrusted" | "rust_missing" };

/** Timings of the Rust kernel's start; every field is null until it has been measured. */
export interface KernelTimingReport {
  spawn_to_ready_ms: number | null;
  warmup_cell_ms: number | null;
  first_user_cell_ms: number | null;
  first_user_from_warm_slot: boolean | null;
}

export interface PoolStateDto {
  rust: WarmSlotState;
  attached: { language: string; notebook_id: string }[];
  prewarm_enabled: boolean;
  timing: KernelTimingReport | null;
}

/** The shared EvCxR cache on disk; `bytes` is 0 when it does not exist. */
export interface RustCacheStatus {
  bytes: number;
  exists: boolean;
}

export type ThemeMode = "system" | "light" | "dark";

/** A kernel variable, or a table or view of the SQL engine. */
export interface VariableInfo {
  name: string;
  var_type: string;
  /** Empty when the engine cannot show a value without evaluating it (Rust). */
  value_preview: string;
  source: "duckdb" | "python" | "rust";
}

export type SecretScope = "Workspace" | "Global";

export interface SecretMeta {
  key: string;
  scope: SecretScope;
  masked_hint: string;
  /** Unix seconds of the last kernel start that received this secret; null until then. */
  last_used: number | null;
}

/** Preferences the host saves and restores between launches. */
export interface AppPreferences {
  dark: boolean;
  reduceMotion: boolean;
  fullWidth: boolean;
  showCounters: boolean;
}


// ---- Git/GitHub sync, workspace manifest, storage, updates, user preferences ----

export type GitAuthSource = "native" | "gh_cli" | "github_oauth" | "none";

export interface GitHubAuthState {
  connected: boolean;
  source: GitAuthSource;
  username: string | null;
  /** A GitHub OAuth client id is compiled in, so the Device Flow can start. */
  oauth_configured: boolean;
  gh_available: boolean;
  git_user_name: string | null;
  git_user_email: string | null;
}

export interface GitHubDeviceFlowChallenge {
  flow_id: string;
  user_code: string;
  verification_uri: string;
  expires_in_secs: number;
  interval_secs: number;
}

export type GitHubDeviceFlowStatus = "pending" | "authorized" | "denied" | "expired" | "cancelled" | "error";

/** One poll of a Device Flow; call again after `interval_secs` while `pending`. */
export interface GitHubDeviceFlowPoll {
  status: GitHubDeviceFlowStatus;
  username: string | null;
  message: string | null;
  interval_secs: number;
}

export type GitPullStrategy = "ff_only" | "rebase";

export interface GitRepoStatus {
  is_repo: boolean;
  branch: string | null;
  remote_url: string | null;
  /** `owner/name` when the remote is on github.com. */
  github_repo: string | null;
  ahead: number;
  behind: number;
  staged: string[];
  modified: string[];
  untracked: string[];
  has_conflicts: boolean;
  conflicted_files: string[];
  active_auth_source: GitAuthSource;
}

/** One commit of the history, newest first. */
export interface GitLogEntry {
  sha: string;
  summary: string;
  author: string;
  /** Seconds since the Unix epoch. */
  timestamp: number;
}

export interface GitBranchInfo {
  name: string;
  current: boolean;
}

export interface GitCommitResult {
  sha: string;
  summary: string;
  files_committed: number;
}

export type GitSyncErrorKind =
  | "auth_required"
  | "non_fast_forward"
  | "no_remote"
  | "offline"
  | "conflict"
  | "timeout"
  | "other";

export interface GitSyncResult {
  operation: "pull" | "push" | "abort";
  ok: boolean;
  auth_source: GitAuthSource;
  error: { kind: GitSyncErrorKind; message: string; conflicted_files: string[] } | null;
  output: string;
}

export type ManifestLanguage = "sql" | "python" | "rust" | "ts" | "js" | "go";

/** `<workspace>/.kernbook`: declarative only, never a secret, never a command. */
export interface WorkspaceManifest {
  schema_version: 1;
  workspace: {
    name: string | null;
    description: string | null;
    default_language: ManifestLanguage | null;
    ignore_paths: string[];
  };
  runtimes: { enabled: ManifestLanguage[] };
  sync: { default_branch: string | null; auto_fetch: boolean };
}

export interface ManifestDiagnostic {
  level: "error" | "warning";
  /** Dotted field such as `workspace.ignore_paths`; null for the whole file. */
  field: string | null;
  message: string;
}

export interface ManifestReadResult {
  /** Null when the file has errors. */
  manifest: WorkspaceManifest | null;
  diagnostics: ManifestDiagnostic[];
}

export interface ManifestWriteResult {
  /** Nothing is written while false. */
  ok: boolean;
  diagnostics: ManifestDiagnostic[];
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

export interface UpdateCheckResult {
  status: "up_to_date" | "update_available" | "unavailable";
  current_version: string;
  latest_version: string | null;
  release_url: string | null;
  published_at: string | null;
}

export type Locale = "en" | "fr";
export type ThemePreset = "miica-obsidian" | "quiet-studio" | "warm-paper" | "high-contrast";
export type StarterTemplate = "welcome" | "runbook" | "blank";
export type ThemeModeSetting = "auto" | "light" | "dark";
export type CodeLanguage = "rust" | "python" | "sql" | "ts" | "js" | "go";

/** Everything Settings controls. Saved as one JSON document by the host; the UI owns defaults and migration. */
export interface UserPreferences {
  locale: Locale;
  themeMode: ThemeModeSetting;
  themePreset: ThemePreset;
  uiDensity: "comfortable" | "compact";
  canvasWidth: "readable" | "full";
  uiZoom: 90 | 100 | 110;
  animationsMode: "system" | "reduced" | "default";
  contrastMode: "system" | "high" | "default";
  /** `"system"`, one of the presets, or a custom name already sanitized to `[a-zA-Z0-9 -]`. */
  codeFontFamily: string;
  codeFontSize: 13 | 14 | 15;
  defaultCellLanguage: CodeLanguage;
  defaultMarkdownMode: "rich" | "raw";
  showLineNumbers: boolean;
  wordWrap: boolean;
  /** Writes an edited notebook to its file shortly after the last edit, in a trusted workspace. */
  autoSave: boolean;
  tabSize: 2 | 4;
  prewarmRustKernel: boolean;
  gitPullStrategy: GitPullStrategy;
  /** Installs JavaScript and TypeScript packages; `pnpm` unless changed. */
  jsPackageManager: JsPackageManager;
  checkForUpdatesOnStartup: boolean;
  /** Absolute paths of the starred notebooks, pinned on top of Welcome and the sidebar, in starring order. */
  favoriteNotebooks: string[];
}

/**
 * Injected by the host app (Tauri desktop, Web preview, or Storybook).
 * Keeps @kernbook/ui completely free of @tauri-apps/api.
 */
export interface KernbookTransport {
  discoverKernels(): Promise<KernelDescriptor[]>;
  runDoctor(): Promise<DoctorCheck[]>;

  // Files & runtime status
  listWorkspaceFiles(): Promise<WorkspaceFile[]>;
  /** Calls `cb` after `.md` files in the folder change outside the app. Returns the function that unsubscribes. */
  onWorkspaceFilesChanged(cb: () => void): () => void;
  openNotebookDialog(): Promise<OpenedNotebook | null>;
  loadNotebook(path: string): Promise<OpenedNotebook>;
  saveNotebook(doc: NotebookDocument): Promise<void>;
  /** Asks for a destination and saves `doc` there (`.md` is added when missing); returns the path, or null when the user cancels. */
  saveNotebookAs(doc: NotebookDocument): Promise<string | null>;
  /** Reopens the notebook left open at the last quit, or null when there is none. */
  restoreSession(): Promise<OpenedNotebook | null>;
  /** Tells the host the notebook was closed, so it is not reopened at the next launch. */
  closeNotebook(): Promise<void>;
  /** Lets the user pick the folder listed in the sidebar; returns it, or null when cancelled. */
  openFolderDialog(): Promise<string | null>;
  /** Shows the open workspace folder in the system file manager; rejects when no folder is open. */
  openWorkspaceInFinder(): Promise<void>;
  /** Notebooks opened or saved lately, latest first; files gone from the disk are left out. */
  listRecentNotebooks(): Promise<RecentNotebook[]>;
  removeRecentNotebook(path: string): Promise<void>;
  /** Folders opened lately, latest first, with their current trust; folders gone from the disk are left out. */
  listRecentWorkspaces(): Promise<RecentWorkspace[]>;
  /** Reopens a folder from the recent list. The host refuses any other path, and never changes its trust. */
  openWorkspace(path: string): Promise<void>;
  removeRecentWorkspace(path: string): Promise<void>;
  /** Whether the first-launch screen is done with; true for an install that predates it. */
  getOnboardingCompleted(): Promise<boolean>;
  setOnboardingCompleted(): Promise<void>;
  /** The folder where Save opens for a new notebook: the user's choice, else `~/Documents/Kernbook`. */
  getDefaultFolder(): Promise<string>;
  /** Asks for a folder and keeps it as the default, telling whether it is empty; null when the user cancels. */
  chooseDefaultFolder(): Promise<{ path: string; empty: boolean } | null>;
  getRuntimeStatus(): Promise<RuntimeStatusSummary>;

  // Kernel pool (a Rust kernel started ahead of the first run) and the shared EvCxR cache
  /** Asks the host to warm the kernels the open notebook needs; an empty list means no notebook is open. */
  triggerPostPaintPrewarm(notebookLanguages: string[]): Promise<void>;
  getPoolState(): Promise<PoolStateDto>;
  setPrewarmPreference(enabled: boolean): Promise<void>;
  getKernelTiming(): Promise<KernelTimingReport | null>;
  /** Calls `cb` on every pool state change. Returns the function that unsubscribes. */
  onPoolStateChanged(cb: (state: PoolStateDto) => void): () => void;
  getRustCacheStatus(): Promise<RustCacheStatus>;
  /** Returns the bytes freed; rejects while a Rust kernel is running a cell or warming. */
  clearRustCache(): Promise<number>;
  /** Tells the host the theme, so the native window chrome follows it; `"system"` follows the OS. */
  setWindowTheme(mode: ThemeMode): Promise<void>;

  // Secrets (values live in the OS keychain, never in the notebook or the database)
  listSecrets(): Promise<SecretMeta[]>;
  saveSecret(scope: SecretScope, key: string, value: string): Promise<SecretMeta>;
  revealSecret(scope: SecretScope, key: string): Promise<string>;
  deleteSecret(scope: SecretScope, key: string): Promise<void>;

  /** Returns the written path, or null when the user cancels the save dialog. */
  exportRedactedDoctorReport(): Promise<string | null>;

  /** The app's version as `major.minor.patch`, read from the host. */
  getAppVersion(): Promise<string>;
  getPreferences(): Promise<AppPreferences>;
  setPreferences(prefs: AppPreferences): Promise<void>;

  // Workspace folder tree (every path is confined to the workspace root by the host)
  listWorkspaceTree(): Promise<WorkspaceTreeNode[]>;
  /** Creates a folder, or a notebook (`.md` is added when missing) inside `parent`; returns the new path. */
  createWorkspaceEntry(parent: string, name: string, kind: WorkspaceEntryKind, locale?: Locale): Promise<string>;
  /** Renames a notebook file in place (`.md` is kept when missing) and carries its cached outputs over; returns the new path. */
  renameNotebook(oldPath: string, newName: string): Promise<string>;
  /** Renames the entry in place; returns the new path. */
  renameWorkspaceEntry(path: string, newName: string): Promise<string>;
  /** Moves the entry into the folder `newParent`; returns the new path. */
  moveWorkspaceEntry(path: string, newParent: string): Promise<string>;
  /** Deletes a file or folder; the workspace root itself is refused. */
  deleteWorkspaceEntry(path: string): Promise<void>;
  /** Calls `cb` when the tree changes outside the app (the app's own writes are suppressed). Returns the unsubscribe function. */
  onWorkspaceTreeChanged(cb: () => void): () => void;
  /** Opens an `http://` or `https://` URL in the system browser; rejects any other scheme. */
  openExternalUrl(url: string): Promise<void>;

  // Background tasks (pinned cells in Background mode; Shortcut cells run through `executeCell`)
  startBackgroundTask(
    ref: BackgroundTaskRef,
    language: BackgroundLanguage,
    code: string,
    crates: CrateDependency[],
    onEvent: (event: BackgroundTaskEvent) => void,
  ): Promise<void>;
  /** Stops the task and resolves once its process group is gone. */
  stopBackgroundTask(ref: BackgroundTaskRef): Promise<void>;
  /** Stops, waits for the port to free, then starts again with `code`. */
  restartBackgroundTask(
    ref: BackgroundTaskRef,
    language: BackgroundLanguage,
    code: string,
    crates: CrateDependency[],
    onEvent: (event: BackgroundTaskEvent) => void,
  ): Promise<void>;
  listBackgroundTasks(): Promise<BackgroundTaskInfo[]>;

  // Execution
  /** With `cell`, the host also caches the finished run so the notebook shows it again when reopened. */
  executeCell(
    kernelName: string,
    code: string,
    onEvent: (event: ExecutionEvent) => void,
    cell?: CellRef,
  ): Promise<void>;
  /** Forgets the cached run of a cell. */
  clearCellOutput(notebookPath: string, cellIndex: number): Promise<void>;
  interruptKernel(): Promise<void>;
  startKernel(name: string): Promise<void>;
  restartKernel(): Promise<void>;
  /**
   * The SQL tables and views, then the variables of the running kernel. A kernel that is busy or starting is left out;
   * rejects in Restricted Mode.
   */
  listVariables(): Promise<VariableInfo[]>;
  /** Drops the embedded SQL engine's connection and every table in it. */
  resetSql(): Promise<void>;
  /** Stops the running kernel and drops the SQL engine's tables. */
  stopKernel(): Promise<void>;
  /** Trusts or distrusts the current workspace folder for good; rejects when no folder is open. */
  setWorkspaceTrust(trusted: boolean, confirmBroad?: boolean): Promise<boolean>;
  /** Whether `welcome.md` already exists in the default folder (Settings → Storage). */
  starterExists(): Promise<boolean>;
  /**
   * Opens the template's notebook (`welcome.md` by default) in the default folder (Settings → Storage), or in the open
   * folder with `inWorkspace`, creating it when missing; an existing file is never overwritten. With `trust`, the
   * folder is trusted only if this call created it; a folder that already existed stays in Restricted Mode. A new
   * `welcome.md` is written in `locale` (English by default).
   */
  createStarterWorkspace(trust: boolean, template?: StarterTemplate, inWorkspace?: boolean, locale?: Locale): Promise<OpenedNotebook>;
  /**
   * Makes `dependencies` the notebook's packages. Rust crates load into the running Rust kernel (rejects with its
   * error); Python, JavaScript/TypeScript and Go packages install in the background with the chosen manager, only
   * in a trusted workspace. `force` reinstalls an unchanged manifest (Retry). Progress comes through
   * `onDependencyStatusChanged`.
   */
  syncDependencies(
    notebookPath: string,
    dependencies: Dependency[],
    jsPackageManager: JsPackageManager,
    force?: boolean,
  ): Promise<DependencySyncResult>;
  getDependencyStatus(): Promise<EcosystemStatus[]>;
  /** The notebook's revisions, newest first; empty for a notebook never saved. */
  listRevisions(notebookPath: string): Promise<Revision[]>;
  getRevision(notebookPath: string, revisionId: number): Promise<RevisionDetail>;
  /** Names a revision; an empty name goes back to the description of the change. */
  renameRevision(notebookPath: string, revisionId: number, title: string): Promise<void>;
  /**
   * Makes the notebook file hold that revision. The text the file had is kept as a revision first, and the
   * restore becomes a new revision that grows from the restored one. Resolves to the notebook as it now is.
   */
  restoreRevision(notebookPath: string, revisionId: number): Promise<OpenedNotebook>;
  /** Calls `cb` when an ecosystem's install state changes. Returns the unsubscribe function. */
  onDependencyStatusChanged(cb: (event: DependencyStatusEvent) => void): () => void;

  /** While set, closing the window calls `handler` instead of closing; call `quitApp` to close for real. */
  setCloseHandler(handler: (() => void) | null): void;
  quitApp(): Promise<void>;

  // Auto-Configure: runs the whitelisted setup steps (`rust-src`, `evcxr-register`, `xcode-clt`)
  autoConfigure(steps: string[], onEvent: (event: SetupEvent) => void): Promise<void>;
  cancelAutoConfigure(): Promise<void>;

  // Preferences document, Git/GitHub sync, manifest, storage, trust and updates.
  /** The saved preferences JSON (any older shape), or null before the first save. */
  getUserPreferences(): Promise<string | null>;
  setUserPreferences(json: string): Promise<void>;

  gitStatus(): Promise<GitRepoStatus>;
  gitInit(): Promise<GitRepoStatus>;
  gitCommit(message: string): Promise<GitCommitResult>;
  gitLog(limit: number): Promise<GitLogEntry[]>;
  gitBranches(): Promise<GitBranchInfo[]>;
  /** Switches to a local branch, or creates it from HEAD when `create`. */
  gitSwitchBranch(name: string, create: boolean): Promise<GitRepoStatus>;
  gitPull(strategy: GitPullStrategy): Promise<GitSyncResult>;
  gitPush(): Promise<GitSyncResult>;
  gitAbortSync(): Promise<GitSyncResult>;
  githubAuthStatus(): Promise<GitHubAuthState>;
  githubDeviceFlowStart(): Promise<GitHubDeviceFlowChallenge>;
  githubDeviceFlowPoll(flowId: string): Promise<GitHubDeviceFlowPoll>;
  githubDeviceFlowCancel(flowId: string): Promise<void>;
  githubAuthDisconnect(): Promise<void>;

  /** The open workspace's `.kernbook`, or null when it has none. */
  readWorkspaceManifest(): Promise<ManifestReadResult | null>;
  writeWorkspaceManifest(manifest: WorkspaceManifest): Promise<ManifestWriteResult>;

  getCacheStats(): Promise<CacheStats>;
  /** Clears cached cell outputs only; notebooks and secrets are never touched. Returns the bytes freed. */
  clearOutputCache(): Promise<number>;
  listTrustedWorkspaces(): Promise<TrustedWorkspaceEntry[]>;
  revokeTrustedWorkspace(path: string): Promise<void>;
  checkForUpdates(): Promise<UpdateCheckResult>;
}
